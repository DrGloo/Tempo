const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
const OPEN_MS = 340;
const CLOSE_MS = 240;

export function thumbnailAt(target: EventTarget | null | undefined): HTMLImageElement | null {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  const host = target instanceof Element ? target.closest('img, button, [role="button"]') : null;
  return host instanceof HTMLImageElement ? host : (host?.querySelector("img") ?? null);
}

export function flightKeyframe(
  image: { x: number; y: number; width: number; height: number },
  thumbnail: { x: number; y: number; width: number; height: number },
  radius: number,
  position = { x: 0.5, y: 0.5 },
) {
  const scale = Math.max(thumbnail.width / image.width, thumbnail.height / image.height);
  const cropX = image.width - thumbnail.width / scale;
  const cropY = image.height - thumbnail.height / scale;
  const [left, top] = [cropX * position.x, cropY * position.y];
  const x =
    thumbnail.x + thumbnail.width / 2 - (image.x + image.width / 2) - (left - cropX / 2) * scale;
  const y =
    thumbnail.y + thumbnail.height / 2 - (image.y + image.height / 2) - (top - cropY / 2) * scale;
  return {
    transform: `translate(${x}px, ${y}px) scale(${scale})`,
    clipPath: `inset(${top}px ${cropX - left}px ${cropY - top}px ${left}px round ${radius / scale}px)`,
  };
}

function cornerRadius(thumbnail: HTMLElement): number {
  let element: HTMLElement | null = thumbnail;
  for (let depth = 0; element && depth < 4; depth += 1, element = element.parentElement) {
    const radius = Number.parseFloat(getComputedStyle(element).borderTopLeftRadius);
    if (radius > 0) return radius;
  }
  return 0;
}

function resolveKeyframe(image: HTMLElement, thumbnail: HTMLElement) {
  const from = image.getBoundingClientRect();
  const to = thumbnail.getBoundingClientRect();
  const view = thumbnail.ownerDocument.defaultView;
  if (!view || !thumbnail.isConnected || !from.width || !from.height || !to.width || !to.height)
    return null;
  if (to.bottom <= 0 || to.top >= view.innerHeight || to.right <= 0 || to.left >= view.innerWidth)
    return null;
  const strip = thumbnail.closest("[data-image-gallery]")?.getBoundingClientRect();
  if (
    strip &&
    (to.right <= strip.left ||
      to.left >= strip.right ||
      to.bottom <= strip.top ||
      to.top >= strip.bottom)
  )
    return null;
  const inner = {
    x: to.x + thumbnail.clientLeft,
    y: to.y + thumbnail.clientTop,
    width: thumbnail.clientWidth || to.width,
    height: thumbnail.clientHeight || to.height,
  };
  const [x = 0.5, y = 0.5] = getComputedStyle(thumbnail)
    .objectPosition.split(" ")
    .map((part) => (part.endsWith("%") ? Number.parseFloat(part) / 100 : 0.5));
  return flightKeyframe(from, inner, cornerRadius(thumbnail), { x, y });
}

function surroundings(image: HTMLElement) {
  const viewport = image.closest('[data-slot="dialog-viewport"]');
  return {
    chrome: [...(viewport?.querySelectorAll("[data-media-chrome]") ?? [])],
    backdrop: viewport?.parentElement?.querySelector('[data-slot="dialog-backdrop"]') ?? null,
  };
}

const SETTLED = { transform: "none", clipPath: "inset(-64px -64px round 8px)" };

function flyImageIn(image: HTMLElement, thumbnail: HTMLElement): void {
  const start = resolveKeyframe(image, thumbnail);
  if (!start) return;
  image.animate([start, SETTLED], { duration: OPEN_MS, easing: EASE });
  for (const element of surroundings(image).chrome) {
    element.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 200,
      delay: 120,
      fill: "backwards",
    });
  }
}

function flyImageBack(image: HTMLElement, thumbnail: HTMLElement): boolean {
  const end = resolveKeyframe(image, thumbnail);
  if (!end) return false;
  const timing = { duration: CLOSE_MS, easing: EASE, fill: "forwards" } as const;
  image.animate([SETTLED, end], timing);
  const { chrome, backdrop } = surroundings(image);
  for (const element of chrome) element.animate([{ opacity: 0 }], { ...timing, duration: 80 });
  backdrop?.animate([{ opacity: 0 }], timing);
  backdrop?.setAttribute("data-image-leaving", "");
  return true;
}

const SLIDE_MS = 320;
const SLIDE_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const SLIDE_GAP = 64;
const LOAD_GRACE_MS = 250;

function siblingThumbnails(thumbnail: HTMLElement, count: number): HTMLElement[] {
  let scope: HTMLElement | null = thumbnail;
  for (let depth = 0; scope && depth < 8; depth += 1, scope = scope.parentElement) {
    const images = [...scope.querySelectorAll("img")];
    if (images.length === count) return images;
    if (images.length > count) break;
  }
  return [];
}

const slideOf = (image: HTMLElement) => image.closest<HTMLElement>("[data-image-slide]") ?? image;

function leaveGhost(image: HTMLElement): HTMLElement | null {
  const popup = image.closest<HTMLElement>('[data-slot="media-dialog-popup"]');
  if (!popup || !image.querySelector("img")?.complete) return null;
  const slide = slideOf(image);
  const from = slide.getBoundingClientRect();
  const origin = popup.getBoundingClientRect();
  const ghost = slide.cloneNode(true) as HTMLElement;
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  Object.assign(ghost.style, {
    position: "absolute",
    margin: "0",
    left: `${from.left - origin.left}px`,
    top: `${from.top - origin.top}px`,
    pointerEvents: "none",
  });
  popup.append(ghost);
  const frame = ghost.querySelector<HTMLElement>('[role="region"]');
  if (frame) {
    frame.style.overflow = "hidden";
    frame.scrollTo({ left: image.scrollLeft, top: image.scrollTop, behavior: "instant" });
  }
  return ghost;
}

export function createImageFlight(thumbnail: HTMLElement | null, start: number, count: number) {
  const thumbnails = thumbnail ? siblingThumbnails(thumbnail, count) : [];
  const timing = { duration: SLIDE_MS, easing: SLIDE_EASE } as const;
  let image: HTMLElement | null = null;
  let index = start;
  let direction: -1 | 1 = 1;
  let leaving = false;
  let waiting: { ghost: HTMLElement; timer: number } | null = null;

  const discardWaiting = () => {
    if (!waiting) return;
    window.clearTimeout(waiting.timer);
    waiting.ghost.remove();
    waiting = null;
  };
  const slideAway = (nextWidth: number): number => {
    if (!waiting) return 0;
    const { ghost, timer } = waiting;
    waiting = null;
    window.clearTimeout(timer);
    const distance = (ghost.offsetWidth + nextWidth) / 2 + SLIDE_GAP;
    ghost
      .animate(
        [
          {},
          { opacity: 1, offset: 0.6 },
          { transform: `translateX(${-direction * distance}px)`, opacity: 0 },
        ],
        {
          ...timing,
          fill: "forwards",
        },
      )
      .finished.then(
        () => ghost.remove(),
        () => ghost.remove(),
      );
    return distance;
  };

  return {
    fromThumbnail: thumbnail !== null,
    arrive(shown: HTMLElement) {
      if (shown === image) return;
      const first = image === null;
      image = shown;
      if (first) {
        if (thumbnail) flyImageIn(shown, thumbnail);
        return;
      }
      const slide = slideOf(shown);
      const distance = slideAway(slide.offsetWidth) || SLIDE_GAP;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      slide.animate(
        [
          { transform: `translateX(${direction * distance}px)`, opacity: 0 },
          { opacity: 1, offset: 0.5 },
          {},
        ],
        timing,
      );
    },
    depart(nextIndex: number) {
      direction = nextIndex > index ? 1 : -1;
      index = nextIndex;
      discardWaiting();
      if (!image?.isConnected) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const ghost = leaveGhost(image);
      if (!ghost) return;
      const timer = window.setTimeout(() => slideAway(ghost.offsetWidth), LOAD_GRACE_MS);
      waiting = { ghost, timer };
    },
    leave(onDone: () => void) {
      if (leaving) return;
      discardWaiting();
      const target = index === start ? thumbnail : thumbnails[index];
      if (image) for (const animation of slideOf(image).getAnimations()) animation.finish();
      if (!image?.isConnected || !target || !flyImageBack(image, target)) {
        onDone();
        return;
      }
      leaving = true;
      window.setTimeout(onDone, CLOSE_MS);
    },
  };
}

const SWIPE_DISTANCE = 60;
const SWIPE_PAUSE_MS = 160;

export function createSwipe(onSwipe: (direction: -1 | 1) => void) {
  let total = 0;
  let last = 0;
  let done = false;
  return (event: { deltaX: number; deltaY: number; ctrlKey: boolean; timeStamp: number }) => {
    if (event.timeStamp - last > SWIPE_PAUSE_MS) {
      total = 0;
      done = false;
    }
    last = event.timeStamp;
    if (done || event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    total += event.deltaX;
    if (Math.abs(total) < SWIPE_DISTANCE) return;
    done = true;
    onSwipe(total > 0 ? 1 : -1);
  };
}
