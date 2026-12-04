import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { environmentCatalog } from "../../connection/catalog";
import { useAppForeground } from "../../lib/appState";
import { themeColorWithAlpha } from "../../lib/mobileTheme";
import { resolveWallpaperMedia } from "../../lib/wallpaperMedia";
import type { EffectiveWallpaperSource } from "../../lib/wallpaperPreferences";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { wallpaperScrimOpacity } from "./wallpaperSurface";

const noSessionGeneration = Atom.make(0);

function WallpaperVideo(props: { readonly uri: string; readonly playing: boolean }) {
  const player = useVideoPlayer(props.uri, (instance) => {
    instance.loop = true;
    instance.muted = true;
    instance.audioMixingMode = "mixWithOthers";
    instance.staysActiveInBackground = false;
  });

  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- drives the native player from derived play state without remounting
  useEffect(() => {
    if (props.playing) {
      void player.play();
      return;
    }
    player.pause();
  }, [player, props.playing]);

  return (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      nativeControls={false}
      allowsPictureInPicture={false}
      pointerEvents="none"
    />
  );
}

function WallpaperImage(props: {
  readonly uri: string;
  readonly playing: boolean;
  readonly animated: boolean;
}) {
  const imageRef = useRef<Image>(null);

  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- expo-image animation is an imperative native control
  useEffect(() => {
    const image = imageRef.current;
    if (!image || !props.animated) return;
    if (props.playing) void image.startAnimating();
    else void image.stopAnimating();
  }, [props.animated, props.playing]);

  return (
    <Image
      ref={imageRef}
      source={{ uri: props.uri }}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      autoplay={props.animated && props.playing}
      pointerEvents="none"
    />
  );
}

export function WallpaperLayer(props: {
  readonly source: EffectiveWallpaperSource;
  readonly playing: boolean;
  readonly dim: number;
}) {
  const { themeVariables } = useAppearancePreferences();
  const appForeground = useAppForeground();
  const sessionGeneration = useAtomValue(
    props.source.kind === "environment"
      ? environmentCatalog.sessionGenerationAtom(props.source.environmentId)
      : noSessionGeneration,
  );
  const [media, setMedia] = useState<Awaited<ReturnType<typeof resolveWallpaperMedia>>>(null);

  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- resolves a local, bundled, or cached remote wallpaper URI for the layer
  useEffect(() => {
    // Re-attempt fetching a remote background when its environment reconnects.
    if (props.source.kind === "environment" && sessionGeneration < 0) return;
    const controller = new AbortController();
    void resolveWallpaperMedia(props.source, controller.signal).then((resolved) => {
      if (controller.signal.aborted) return;
      setMedia((previous) =>
        previous?.kind === resolved?.kind &&
        previous?.uri === resolved?.uri &&
        previous?.posterUri === resolved?.posterUri
          ? previous
          : resolved,
      );
    });
    return () => {
      controller.abort();
    };
  }, [props.source, sessionGeneration]);

  if (media === null) return null;

  const canvas = themeVariables["--color-screen"];
  const scrimColor = themeColorWithAlpha(canvas, wallpaperScrimOpacity(props.dim));
  const showStillPoster = media.kind === "video" && !props.playing && media.posterUri !== null;
  const mountVideo = media.kind === "video" && (props.playing || media.posterUri === null);
  // Keep a paused video mounted while the app is foregrounded so resume holds the frame.
  const videoActive = mountVideo && appForeground;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden>
      {showStillPoster ? (
        <WallpaperImage
          key={`poster:${media.posterUri}`}
          uri={media.posterUri!}
          playing={false}
          animated={false}
        />
      ) : null}
      {videoActive ? (
        <WallpaperVideo key={`video:${media.uri}`} uri={media.uri} playing={props.playing} />
      ) : null}
      {media.kind === "image" ? (
        <WallpaperImage
          key={`image:${media.uri}`}
          uri={media.uri}
          playing={props.playing}
          animated
        />
      ) : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: scrimColor }]} />
    </View>
  );
}
