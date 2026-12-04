import { THEME_BACKGROUND_VIDEO_MAX_BYTES } from "@drgloo/contracts";
import { THEME_BACKGROUND_LOOPS } from "../../../../lib/wallpaperGalleryAssets";
import { Image } from "expo-image";
import * as Schema from "effect/Schema";
import { msg, T, useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../../../components/ui/AppText";
import { ListActionRow } from "../../../../components/ui/ListActionRow";
import { SliderRow } from "../../../../components/ui/SliderRow";
import * as Dialog from "../../../../components/ui/Dialog";
import { SettingsSection } from "../../components/SettingsSection";
import { SettingsSwitchRow } from "../../components/SettingsSwitchRow";
import { MAX_WALLPAPER_DIM, MIN_WALLPAPER_DIM } from "../../../../lib/wallpaperPreferences";
import { themeBackgroundLoopName } from "../../../../lib/wallpaperLoopNames";
import { WallpaperTooLargeError } from "../../../../lib/wallpaperStorage";
import { useAppearancePreferences } from "../AppearancePreferencesProvider";

const isWallpaperTooLargeError = Schema.is(WallpaperTooLargeError);

async function pickWallpaperMedia(): Promise<{
  readonly uri: string;
  readonly mimeType: string;
  readonly name: string | null;
  readonly sizeBytes: number | null;
} | null> {
  const imagePicker = await import("expo-image-picker");
  const result = await imagePicker.launchImageLibraryAsync({
    mediaTypes: ["images", "videos"],
    allowsMultipleSelection: false,
    quality: 1,
    shouldDownloadFromNetwork: true,
  });
  if (result.canceled || result.assets.length === 0) return null;
  const asset = result.assets[0]!;
  const mimeType = (
    asset.mimeType ?? (asset.type === "video" ? "video/mp4" : "image/jpeg")
  ).toLowerCase();
  return {
    uri: asset.uri,
    mimeType,
    name: asset.fileName ?? null,
    sizeBytes: asset.fileSize ?? null,
  };
}

function WallpaperGalleryModal(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onPick: (id: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const insets = useSafeAreaInsets();
  if (!props.open) return null;
  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={props.onClose}
    >
      <View className="flex-1 bg-screen" style={{ paddingTop: insets.top + 12 }}>
        <View className="flex-row items-center justify-between px-5 pb-3">
          <Text textRole="headline" className="font-tempo-medium text-foreground">
            <T>Wallpaper gallery</T>
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={props.onClose}
            className="min-h-11 justify-center px-2"
          >
            <Text className="text-accent">{gt("Done")}</Text>
          </Pressable>
        </View>
        <Text className="px-5 pb-4 text-sm text-foreground-muted">
          <T>Built-in loops. Thumbnails stay still; turn on Animate wallpaper to play.</T>
        </Text>
        <ScrollView contentContainerClassName="flex-row flex-wrap gap-3 px-5 pb-8">
          {THEME_BACKGROUND_LOOPS.map((loop) => {
            const name = themeBackgroundLoopName(loop.id, m);
            return (
              <Pressable
                key={loop.id}
                accessibilityRole="button"
                accessibilityLabel={name}
                onPress={() => {
                  props.onPick(loop.id);
                  props.onClose();
                }}
                className="w-[47%] overflow-hidden rounded-xl bg-grouped-card"
              >
                <Image
                  source={loop.posterUrl}
                  style={{ width: "100%", aspectRatio: 16 / 9 }}
                  contentFit="cover"
                />
                <Text className="px-3 py-2 text-sm font-tempo-medium text-foreground">{name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

export function WallpaperAppearanceSection() {
  const gt = useGT();
  const m = useMessages();
  const {
    isReady,
    wallpaper,
    hasSyncedWallpaper,
    isUsingSyncedWallpaper,
    wallpaperAnimate,
    wallpaperDim,
    setWallpaperFromPicker,
    setWallpaperFromGallery,
    restoreSyncedWallpaper,
    removeWallpaper,
    setWallpaperAnimate,
    setWallpaperDim,
  } = useAppearancePreferences();
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const videoLimitMb = THEME_BACKGROUND_VIDEO_MAX_BYTES / (1024 * 1024);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    const result = await action().then(
      () => null as string | null,
      (error: unknown) =>
        isWallpaperTooLargeError(error)
          ? error.message
          : error instanceof Error
            ? error.message
            : m(msg("Could not update the wallpaper.")),
    );
    setBusy(false);
    if (result !== null) Dialog.alert(gt("Wallpaper"), result);
  };

  return (
    <View className="gap-3">
      <SettingsSection
        title={gt("Wallpaper")}
        footer={
          isUsingSyncedWallpaper
            ? gt(
                "Using the background synced from your paired server. Photos and videos picked here stay on this device (up to {mb} MB).",
                { mb: videoLimitMb },
              )
            : gt("Photos and videos stay on this device. Videos can be up to {mb} MB.", {
                mb: videoLimitMb,
              })
        }
      >
        <ListActionRow
          icon="photo"
          label={gt("Choose photo or video")}
          disabled={!isReady || busy}
          onPress={() => {
            void run(async () => {
              const picked = await pickWallpaperMedia();
              if (picked === null) return;
              if (
                picked.mimeType.startsWith("video/") &&
                typeof picked.sizeBytes === "number" &&
                picked.sizeBytes > THEME_BACKGROUND_VIDEO_MAX_BYTES
              ) {
                throw WallpaperTooLargeError.forLimit();
              }
              await setWallpaperFromPicker(picked);
            });
          }}
        />
        <ListActionRow
          icon="square.grid.2x2"
          label={gt("Gallery")}
          disabled={!isReady || busy}
          onPress={() => setGalleryOpen(true)}
        />
        {hasSyncedWallpaper && !isUsingSyncedWallpaper ? (
          <ListActionRow
            icon="arrow.clockwise"
            label={gt("Use synced background")}
            disabled={!isReady || busy}
            onPress={() => {
              void run(restoreSyncedWallpaper);
            }}
          />
        ) : null}
        {wallpaper !== null ? (
          <ListActionRow
            icon="trash"
            label={isUsingSyncedWallpaper ? gt("Hide synced background") : gt("Remove wallpaper")}
            tone="danger"
            disabled={!isReady || busy}
            onPress={() => {
              void run(removeWallpaper);
            }}
          />
        ) : null}
        <SettingsSwitchRow
          icon="play"
          label={gt("Animate wallpaper")}
          subtitle={gt("Off by default. Keeps animated wallpapers still until you turn this on.")}
          disabled={!isReady}
          value={wallpaperAnimate}
          onValueChange={setWallpaperAnimate}
        />
        <SliderRow
          icon="slider.horizontal.3"
          label={gt("Dim")}
          disabled={!isReady}
          min={MIN_WALLPAPER_DIM}
          max={MAX_WALLPAPER_DIM}
          step={1}
          value={wallpaperDim}
          valueLabel={`${wallpaperDim}%`}
          onChange={setWallpaperDim}
        />
      </SettingsSection>
      <WallpaperGalleryModal
        open={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        onPick={(id) => {
          void run(() => setWallpaperFromGallery(id));
        }}
      />
    </View>
  );
}
