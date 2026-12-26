import type { CoreState } from "./rhythm";
import robotAtlas from "./assets/mascots/robot-3d.webp";
import hologramAtlas from "./assets/mascots/hologram.webp";
import pixelAtlas from "./assets/mascots/pixel.webp";

export type MascotSkin = "robot-3d" | "hologram" | "pixel" | "classic";
export type MascotPose = "idle" | "listening" | "thinking" | "delighted";
export const DEFAULT_MASCOT_SKIN: MascotSkin = "pixel";
export const MASCOT_SKINS: { id: MascotSkin; label: string }[] = [
  { id: "robot-3d", label: "Robô 3D" },
  { id: "hologram", label: "Holograma" },
  { id: "pixel", label: "Pixel Art" },
  { id: "classic", label: "Clássico" },
];

export const MASCOT_ATLASES: Record<Exclude<MascotSkin, "classic">, string> = {
  "robot-3d": robotAtlas,
  hologram: hologramAtlas,
  pixel: pixelAtlas,
};

export function isMascotSkin(value: unknown): value is MascotSkin {
  return MASCOT_SKINS.some((skin) => skin.id === value);
}

const QUADRANT: Record<MascotPose, string> = {
  idle: "0% 0%",
  listening: "100% 0%",
  thinking: "0% 100%",
  delighted: "100% 100%",
};

/** Each atlas has four equal, centered square frames with a shared baseline. */
export function getMascotPose(
  mode: CoreState,
  speaking: boolean,
  reaction: "wave" | "cheer" | "alert" | null,
): MascotPose {
  if (mode === "alert" || reaction === "alert" || mode === "listening") return "listening";
  if (mode === "thinking") return "thinking";
  if (speaking || mode === "responding" || reaction === "wave" || reaction === "cheer") return "delighted";
  return "idle";
}

export function MascotArt({ skin, mode, speaking, reaction, reduced }: {
  skin: Exclude<MascotSkin, "classic">;
  mode: CoreState;
  speaking: boolean;
  reaction: "wave" | "cheer" | "alert" | null;
  reduced: boolean;
}) {
  const pose = getMascotPose(mode, speaking, reaction);
  // No fabricated facial movement; each pose is a real, distinct frame. The CSS
  // supplies small body motions whose timing follows this state and skin.
  return (
    <span
      aria-hidden="true"
      className="mascot-canvas mascot-sprite"
      data-skin={skin}
      data-mode={mode}
      data-pose={pose}
      data-talking={(speaking || mode === "responding") || undefined}
      data-reaction={reaction || undefined}
      data-alert={(mode === "alert" || reaction === "alert") || undefined}
      data-reduced={reduced || undefined}
      style={{ backgroundImage: `url("${MASCOT_ATLASES[skin]}")`, backgroundPosition: QUADRANT[pose] }}
    />
  );
}
