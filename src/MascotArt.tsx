import { useId } from "react";
import type { CoreState } from "./rhythm";

export type MascotSkin = "sentinel" | "orbital" | "vesper" | "classic";
export const MASCOT_SKINS: { id: MascotSkin; label: string }[] = [
  { id: "sentinel", label: "Sentinela" },
  { id: "orbital", label: "Órbita" },
  { id: "vesper", label: "Vesper" },
  { id: "classic", label: "Clássico" },
];

export function MascotArt({ skin, mode, speaking, reaction, reduced }: {
  skin: Exclude<MascotSkin, "classic">;
  mode: CoreState;
  speaking: boolean;
  reaction: "wave" | "cheer" | "alert" | null;
  reduced: boolean;
}) {
  const id = useId().replace(/:/g, "");
  const url = (name: string) => `url(#${id}-${name})`;
  const alert = mode === "alert" || reaction === "alert";
  const talking = speaking || mode === "responding";
  return (
    <svg viewBox="0 0 128 128" className="mascot-canvas mascot-vector" data-skin={skin} data-mode={mode}
      data-talking={talking || undefined} data-reaction={reaction || undefined} data-alert={alert || undefined}
      data-reduced={reduced || undefined} aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id={id+"-shell"} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#e2eff5" /><stop offset=".19" stopColor="#90b0c1" />
          <stop offset=".46" stopColor="#425d72" /><stop offset=".77" stopColor="#1a2b3b" /><stop offset="1" stopColor="#10202b" />
        </linearGradient>
        <linearGradient id={id+"-shell-dark"} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#718fa4" /><stop offset=".27" stopColor="#263b50" />
          <stop offset=".68" stopColor="#0c1724" /><stop offset="1" stopColor="#273a46" />
        </linearGradient>
        <linearGradient id={id+"-glass"} x1="0" y1="0" x2=".9" y2="1">
          <stop offset="0" stopColor="#335569" /><stop offset=".22" stopColor="#112436" />
          <stop offset=".54" stopColor="#040c16" /><stop offset="1" stopColor="#15282e" />
        </linearGradient>
        <radialGradient id={id+"-aura"}>
          <stop offset="0" stopColor="var(--pet-light)" stopOpacity=".35" /><stop offset=".55" stopColor="var(--pet-light)" stopOpacity=".12" /><stop offset="1" stopColor="var(--pet-light)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id+"-light"} x1="0" x2=".85" y1="0" y2=".5">
          <stop offset="0" stopColor="#fbffff" /><stop offset=".37" stopColor="var(--pet-light)" /><stop offset="1" stopColor="var(--pet-light)" stopOpacity=".64" />
        </linearGradient>
      </defs>
      <ellipse cx="64" cy="107" rx="26" ry="9" fill={url("aura")} className="pet-floor-light" />
      <g className="pet-assembly">
        {skin === "sentinel" && (
          <>
            <g className="pet-reactor">
              <path d="M38 79 47 70H81L90 79 83 101 64 112 45 101Z" fill={url("shell-dark")} stroke="#93b6c966" strokeWidth=".9" />
              <path d="m46 84 18 8 18-8-4 13-14 8-14-8Z" fill="#08121a" stroke="#63849d80" />
              <path d="m55 91 9 5 9-5-9 10Z" fill={url("light")} className="pet-light" />
              <path d="M40 92 31 82 25 84 33 98 41 101Z M88 92 97 82 103 84 95 98 87 101Z" fill={url("shell")} stroke="#9cb5c680" strokeWidth=".7" />
              <path d="m49 100 15 11 15-11-15 19Z" fill={url("aura")} className="pet-thruster" />
            </g>
            <g className="pet-face">
              <path d="M26 35 43 18 82 16 102 36 109 58 99 77 83 88H45L28 77 19 57Z" fill={url("shell")} stroke="#c3dce980" strokeWidth="1" />
              <path d="M26 35 43 18 65 17 48 29 38 42 20 56Z" fill="#e3f6fb" fillOpacity=".25" />
              <path d="m82 16 20 20 7 22-12 4-8-22-15-15Z" fill="#111d2d" fillOpacity=".8" />
              <path d="M30 40 44 31 84 31 98 44 98 64 83 75H45L30 64Z" fill={url("glass")} stroke="#9ab3c780" strokeWidth="1.1" />
              <path d="M36 42 46 36 84 36 92 43 92 49 87 45H46l-10 6Z" fill="#daeef8" fillOpacity=".1" />
              <path d="M34 49h5M89 49h5 M37 69h11m32 0h11" stroke="var(--pet-light)" strokeOpacity=".4" strokeWidth="1" />
              <g className="pet-eyes">
                <path d="M42 51 57 48 59 56 47 61 42 58Z M86 51 71 48 69 56 81 61 86 58Z" fill={url("light")} className="pet-light" />
              </g>
              <path d="M60 64h8m-13 4h18" stroke="var(--pet-light)" strokeOpacity=".8" strokeWidth="1.5" strokeLinecap="round" className="pet-speech" />
              <path d="m22 55-8 2 2 17 11 4 M106 55l8 2-2 17-11 4" fill={url("shell-dark")} stroke="#8cafc583" strokeWidth="1.2" />
              <path d="m14 62 4 6M114 62l-4 6" stroke="var(--pet-light)" strokeLinecap="round" strokeWidth="2" className="pet-light" />
              <path d="M57 24H71l-2 3H59Z" fill="var(--pet-light)" className="pet-beacon" />
            </g>
            <g className="pet-listen-arcs" fill="none" stroke="var(--pet-light)" strokeWidth="1.5">
              <path d="M13 37Q3 56 13 77" /><path d="M115 37q10 19 0 40" />
            </g>
          </>
        )}
        {skin === "orbital" && (
          <>
            <g className="pet-orbit-ring">
              <ellipse cx="64" cy="61" rx="49" ry="32" transform="rotate(-26 64 61)" fill="none" stroke="#54758b" strokeWidth="7" />
              <ellipse cx="64" cy="61" rx="49" ry="32" transform="rotate(-26 64 61)" fill="none" stroke="#c6e4ec" strokeOpacity=".52" strokeWidth="1" />
              <path d="M23 88Q11 76 23 57 M108 41q10 16-2 29" fill="none" stroke="var(--pet-light)" strokeLinecap="round" strokeWidth="3" className="pet-light" />
            </g>
            <g className="pet-reactor">
              <path d="M46 89 64 97 82 89 77 109 64 115 51 109Z" fill={url("shell-dark")} stroke="#76a5b8" strokeOpacity=".8" />
              <ellipse cx="64" cy="104" rx="8" ry="5" fill={url("light")} className="pet-thruster" />
            </g>
            <g className="pet-face">
              <circle cx="64" cy="59" r="36" fill={url("shell")} stroke="#dceff8" strokeOpacity=".6" />
              <path d="M34 38Q53 22 73 25L68 34 45 43 30 58Z" fill="#c7e8f4" fillOpacity=".45" />
              <path d="M87 84 99 59 94 43 82 32 76 34 90 48 90 67Z" fill="#0d1c29" />
              <circle cx="64" cy="59" r="26" fill={url("glass")} stroke="#86aabb" strokeWidth="1.4" />
              <g className="pet-orbit-iris">
                <circle cx="64" cy="59" r="16" fill="#06141d" stroke="var(--pet-light)" strokeOpacity=".42" strokeWidth="3" strokeDasharray="24 9" />
                <circle cx="64" cy="59" r="11" fill={url("light")} className="pet-light" />
                <circle cx="64" cy="59" r="5" fill="#051623" />
                <circle cx="60" cy="55" r="2" fill="#fff" />
              </g>
              <path d="M48 78h8 m16 0h8 M51 41h26" stroke="var(--pet-light)" strokeOpacity=".6" strokeWidth="1.2" strokeLinecap="round" className="pet-speech" />
            </g>
            <g className="pet-orbit-satellite">
              <path d="m20 67 11-4 6 8-8 8-11-4Z" fill={url("shell-dark")} stroke="#8fafc1" strokeWidth=".8" />
              <path d="m24 68 5 2-1 4-6-2Z" fill="var(--pet-light)" />
              <path d="m98 47 10-6 8 7-3 11-11-1Z" fill={url("shell-dark")} stroke="#8fafc1" strokeWidth=".8" />
              <path d="m104 48 6-1 1 4-6 2Z" fill="var(--pet-light)" />
            </g>
            <g className="pet-listen-arcs" stroke="var(--pet-light)" strokeWidth="1.3" fill="none">
              <path d="M17 28Q64-4 111 28M17 94q47 32 94 0" />
            </g>
          </>
        )}
        {skin === "vesper" && (
          <>
            <g className="pet-reactor">
              <path d="M39 81 64 76 89 81 82 104 64 115 46 104Z" fill={url("shell-dark")} stroke="#7a9aad" strokeOpacity=".75" />
              <path d="m46 87 18 9 18-9-7 14-11 8-11-8Z" fill="#07121d" />
              <path d="M64 91 71 99 64 107 57 99Z" fill={url("light")} className="pet-thruster" />
              <path d="M38 87 24 82 29 99 47 104 M90 87l14-5-5 17-18 5" fill={url("shell")} stroke="#9dbfe080" strokeWidth=".75" />
            </g>
            <g className="pet-face">
              <path d="M17 16 46 31H82l29-15-5 31 7 19-17 15-32 14L32 81 15 66l7-19Z" fill={url("shell")} stroke="#d4ecfb8a" />
              <path d="M17 16 46 31 30 48 22 47Z M111 16 82 31l16 17 8-1Z" fill={url("shell-dark")} />
              <path d="m23 25 16 9-10 8Z m82 0-16 9 10 8Z" fill="var(--pet-light)" opacity=".49" />
              <path d="m31 48 14-10 19 3 19-3 14 10 8 17-14 13-27 12-27-12-14-13Z" fill={url("glass")} stroke="#91afc47d" strokeWidth="1" />
              <path d="M31 48 64 41 97 48 85 45H43Z" fill="#b3dcea" opacity=".13" />
              <g className="pet-eyes">
                <path d="m32 54 27 5-7 9-16-5Z M96 54l-27 5 7 9 16-5Z" fill={url("light")} className="pet-light" />
              </g>
              <path d="m52 74 12 5 12-5-12 10Z" fill="#668496" /><path d="m59 78 5 2 5-2" stroke="var(--pet-light)" strokeWidth="1.8" strokeLinecap="round" className="pet-speech" />
              <path d="M58 36H70l-6 7Z" fill="var(--pet-light)" className="pet-beacon" />
            </g>
            <g className="pet-listen-arcs" stroke="var(--pet-light)" strokeWidth="1.4" fill="none">
              <path d="M14 23q-9 7-7 20 M114 23q9 7 7 20" />
            </g>
          </>
        )}
      </g>
      <path d="M46 117h36" stroke="var(--pet-light)" strokeWidth="1" strokeOpacity=".32" strokeLinecap="round" />
    </svg>
  );
}
