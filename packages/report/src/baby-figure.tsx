import type { ReactNode } from "react";
import { babyAge, gramsDelta, measureText, shortDate } from "@babylog/core/format";
import { HIGH_TEMP_C, TYPE_NAME, type Baby, type Measurement, type Measurements, type MeasureType } from "@babylog/core/records";
import { cn } from "@babylog/ui/utils";
import { Act, type Go } from "./nav.js";

/**
 * The baby, drawn: a small figure that grows with the baby's age, with what was measured around it.
 * Each measurement is shown by the tool that takes it, held to the figure: a ruler beside it (height),
 * a tape round the forehead (head size), a thermometer under the arm (temperature) and the scale it is on
 * (weight). The ring around all of it fills from birth to the first birthday.
 *
 * The figure has six postures, chosen by age alone (before birth; 0, 3, 6, 9 and 11 months), and between
 * them it grows a little every day (its size, and its hair). It says nothing about what a baby of that age
 * does or should do: it is a drawing, not a reading.
 *
 * It is drawn with depth: the disc is a raised surface over the page (a card's colour, with the shadow of the
 * tab bar), inside it there is a floor seen from a little above, the scale stands on that floor, and the baby
 * casts a shadow on the scale. The round parts are shaded as round (`vol()`). The cards of the measurements float over it.
 *
 * Everything is placed by SVG attributes (the site's CSP allows no inline styles). What moves is moved by
 * the stylesheet of the page that shows it (`data-fig-*`), and stays still where there is none.
 */

const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
/** The same day a year on (the first birthday), as a date. */
function yearOn(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y + 1, m, 0)).getUTCDate();
  return `${y + 1}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** Where a pregnancy starts on the ring: this many days before the day the baby is due. */
const TERM = 280;
/** The ages (in days) at which the posture changes, and how large each posture is drawn. */
const FROM = [-TERM, 0, 90, 180, 270, 330, 365];
const SIZE = [1, 1.22, 1.05, 1, 1, 0.93];
/** Where the head is in each posture (x, y, turn, size), the top of the figure, the thermometer's end, and the shadow under it (its middle, half its width). */
const POSE: { head: [number, number, number, number]; top: number; thermo: [number, number]; shadow: [number, number] }[] = [
  { head: [158, 204, -18, 0.8], top: 162, thermo: [100, 228], shadow: [179, 0] },
  { head: [179, 204, 0, 1], top: 152, thermo: [118, 250], shadow: [179, 42] },
  { head: [140, 246, -4, 1], top: 194, thermo: [84, 288], shadow: [170, 62] },
  { head: [179, 172, 0, 1], top: 120, thermo: [118, 230], shadow: [179, 64] },
  { head: [206, 230, 6, 1], top: 178, thermo: [120, 230], shadow: [152, 62] },
  { head: [179, 152, 0, 1], top: 100, thermo: [128, 250], shadow: [179, 46] },
];
/** The figure stands on the scale here, and grows from this point. */
const FOOT: [number, number] = [179, 322];
const n = (v: number) => Math.round(v * 10) / 10;

const SKIN = "fill-figure-skin";
const SHADE = "fill-figure-shade";

/** A circle of the drawing: x, y, radius. */
type Round = [number, number, number];
const circle = ([x, y, r]: Round) => `M${n(x - r)} ${n(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
/** The outline around two circles: a limb's piece, thicker at one end than at the other. */
function hull(a: Round, b: Round): string {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const dist = Math.hypot(dx, dy);
  if (dist <= Math.abs(a[2] - b[2])) return circle(a[2] > b[2] ? a : b);
  const turn = Math.atan2(dy, dx);
  const open = Math.acos((a[2] - b[2]) / dist);
  const on = ([x, y, r]: Round, at: number) => `${n(x + r * Math.cos(at))} ${n(y + r * Math.sin(at))}`;
  return `M${on(a, turn + open)}L${on(b, turn + open)}A${b[2]} ${b[2]} 0 ${open > Math.PI / 2 ? 1 : 0} 0 ${on(b, turn - open)}L${on(a, turn - open)}A${a[2]} ${a[2]} 0 ${open < Math.PI / 2 ? 1 : 0} 0 ${on(a, turn + open)}Z`;
}
/** A limb through its joints (shoulder, elbow, wrist). */
const limb = (...joints: Round[]) => joints.slice(1).map((j, i) => hull(joints[i]!, j)).join("");
/** A hand at the end of an arm: the palm and a thumb, and the fingers when it is open (`to`: where they point, in degrees). */
function hand(x: number, y: number, r: number, to: number, open = false): string {
  const at = (deg: number, far: number, size: number): Round => [x + far * r * Math.cos(((to + deg) * Math.PI) / 180), y + far * r * Math.sin(((to + deg) * Math.PI) / 180), size * r];
  const fingers = open ? [-42, -14, 14, 42].map((deg, i) => hull([x, y, r * 0.5], at(deg, i === 1 || i === 2 ? 1.55 : 1.4, 0.3))) : [];
  return [circle([x, y, r]), hull([x, y, r * 0.6], at(open ? 96 : 80, open ? 1.25 : 0.95, 0.36)), ...fingers].join("");
}
/**
 * A part of the body, shaded as round: its own colour, and over it the light from the upper left and the dusk
 * at its rim (`#fig-vol`). `cast`: it lies over another part, and casts a little shadow there.
 */
const part = (d: string, fill = SKIN, cast = false) => (
  <>
    {cast && <path d={d} transform="translate(0.8 2)" opacity="0.1" className="fill-figure-ink" />}
    <path d={d} className={fill} />
    <path d={d} fill="url(#fig-vol)" />
  </>
);
/** How strongly a tool is drawn: the others step back when one measurement is being read. */
type Fade = (type: MeasureType) => number | undefined;
const thermometer = (fade: Fade, bx: number, by: number, tx: number, ty: number) => (
  <g data-fig-tool="temperature" opacity={fade("temperature")} className="stroke-chart-3">
    <path d={`M${bx} ${by}L${tx} ${ty}`} strokeWidth="5" />
    <circle cx={bx} cy={by} r="4" className="fill-chart-3" />
  </g>
);
/** The sole of a foot turned to us: five toes over it. */
const sole = (side: "l" | "r", x: number, y: number, turn: number) => (
  <g data-fig-kick={side}>
    <g transform={`rotate(${turn} ${x} ${y})`}>
      {part(`${[-11, -5.5, 0.5, 6, 10.5].map((dx, i) => circle([x + dx, y - 17 + Math.abs(i - 1.6) * 1.6, i === 0 ? 4.6 : 3.6 - i * 0.2])).join("")}M${x - 14} ${y}C${x - 14} ${y - 11} ${x - 8} ${y - 16} ${x} ${y - 16}C${x + 8} ${y - 16} ${x + 13} ${y - 10} ${x + 13} ${y}C${x + 13} ${y + 12} ${x + 8} ${y + 18} ${x} ${y + 18}C${x - 8} ${y + 18} ${x - 14} ${y + 12} ${x - 14} ${y}Z`, SKIN, true)}
      <ellipse cx={x} cy={y + 3} rx="7.5" ry="9.5" opacity="0.6" fill="url(#fig-blush)" />
    </g>
  </g>
);
/** A foot seen from its side, toes at `tx`. */
const foot = (hx: number, hy: number, tx: number, ty: number, fill = SKIN) => part(hull([hx, hy, 8.5], [tx, ty, 6.5]) + circle([tx + Math.sign(tx - hx) * 4, ty - 2.5, 3.6]), fill);
/** A diaper's band along its top, and the tabs that close it. */
const band = (d: string, tabs: [number, number, number][]) => (
  <>
    <path d={d} strokeWidth="5" opacity="0.5" className="stroke-white" />
    {tabs.map(([x, y, turn]) => (
      <rect key={x} x={x - 5} y={y - 3.5} width="10" height="7" rx="2.5" opacity="0.9" transform={`rotate(${turn} ${x} ${y})`} className="fill-white" />
    ))}
  </>
);
/** The shadow of the chin on the chest. */
const neck = (x: number, y: number) => <ellipse cx={x} cy={y} rx="26" ry="7" opacity="0.8" fill="url(#fig-cast)" />;
const navel = (x: number, y: number) => <path d={`M${x - 3} ${y}q3 3 6 0`} strokeWidth="2" className="stroke-figure-shade" />;

/** What of a posture lies behind the head, and what lies in front of it. The diaper (or the wrap) takes `cloth`. */
function body(stage: number, cloth: string, fade: Fade): { back: ReactNode; front: ReactNode } {
  switch (stage) {
    // Before birth: curled up, asleep, in a bubble.
    case 0:
      return {
        back: (
          <>
            <circle cx="179" cy="226" r="92" opacity="0.35" className="fill-figure-blush" />
            <circle cx="179" cy="226" r="92" fill="url(#fig-vol)" />
            <path d="M108 190A80 80 0 0 1 146 152" strokeWidth="5" opacity="0.7" className="stroke-white" />
            <circle cx="103" cy="204" r="2.5" opacity="0.7" className="fill-white" />
            {part("M172 236C196 214 244 226 252 258C258 286 236 306 210 302C186 298 168 280 166 260C165 250 167 242 172 236Z")}
            {part(limb([228, 276, 18], [188, 292, 13], [173, 272, 9]) + hull([172, 269, 8], [162, 261, 6.5]) + circle([158, 258, 3.4]), SKIN, true)}
          </>
        ),
        front: part(limb([198, 240, 11], [180, 254, 9]) + hand(173, 256, 8.5, 200), SKIN, true),
      };
    // The first months: wrapped, one hand out at the fold.
    case 1:
      return {
        back: part("M133 256C128 228 230 228 225 256C230 290 212 325 179 325C146 325 128 290 133 256Z", cloth),
        front: (
          <>
            <path d="M135 251C156 267 200 267 223 251C210 274 178 288 141 291C134 279 132 264 135 251Z" opacity="0.3" className="fill-white" />
            <path d="M223 251C210 274 178 288 141 291" strokeWidth="3" opacity="0.85" className="stroke-white" />
            <path d="M152 300C166 312 190 314 206 304" strokeWidth="2.5" opacity="0.45" className="stroke-white" />
            {part(hand(204, 263, 8.5, -60), SKIN, true)}
            {thermometer(fade, 142, 263, 118, 250)}
          </>
        ),
      };
    // On the tummy, head up, on its forearms.
    case 2:
      return {
        back: (
          <g transform="translate(-20 0)">
            {part(limb([262, 298, 13], [284, 304, 10], [287, 281, 8]), SHADE)}
            {foot(287, 279, 281, 268, SHADE)}
            {part(limb([154, 292, 11], [130, 311, 9]) + hand(123, 313, 8.5, 180), SHADE)}
            {part("M146 296C144 270 196 258 236 260C262 262 284 276 284 296C284 310 264 318 240 318H170C154 318 147 310 146 296Z")}
            {part("M228 260C262 258 287 274 286 298C285 312 264 318 242 318C230 302 222 280 228 260Z", cloth)}
            {band("M229 262C223 281 231 301 242 316", [[233, 288, 80]])}
            {part(limb([256, 305, 14], [291, 311, 11], [305, 290, 8.5]), SKIN, true)}
            {foot(305, 287, 313, 276)}
          </g>
        ),
        front: (
          <>
            {part(limb([160, 295, 12], [166, 311, 10], [132, 314, 8.5]) + hand(124, 314, 9, 180), SKIN, true)}
            {thermometer(fade, 104, 300, 84, 288)}
          </>
        ),
      };
    // Sitting up, a hand in the air.
    case 3:
      return {
        back: (
          <>
            {part(limb([164, 300, 15], [136, 306, 13]) + limb([194, 300, 15], [222, 306, 13]))}
            {part("M147 234C150 210 208 210 211 234C224 256 226 300 204 314H154C132 300 134 256 147 234Z")}
            {neck(179, 226)}
            {navel(179, 270)}
            {part("M136 282C156 292 202 292 222 282C224 300 214 312 202 316H156C144 312 134 300 136 282Z", cloth)}
            {band("M139 285C158 294 200 294 219 285", [[148, 292, 20], [210, 292, -20]])}
            {sole("l", 129, 303, -20)}
            {sole("r", 229, 303, 20)}
            {part(limb([151, 237, 12], [131, 260, 10.5], [139, 280, 9.5]) + hand(142, 287, 9.5, 70), SKIN, true)}
            <g data-fig-wave>{part(limb([207, 237, 12], [234, 233, 10], [244, 213, 9]) + hand(246, 203, 10, -84, true), SKIN, true)}</g>
          </>
        ),
        front: thermometer(fade, 140, 244, 118, 230),
      };
    // Crawling.
    case 4:
      return {
        back: (
          <>
            {part(limb([124, 276, 14], [152, 304, 11], [132, 312, 8]), SHADE)}
            {foot(132, 312, 121, 311, SHADE)}
            {part(limb([170, 274, 11], [164, 306, 9]) + hull([160, 313, 7], [171, 313, 6.5]), SHADE)}
            {part("M104 262C106 240 150 236 180 240C200 242 206 258 202 272C198 288 176 296 150 296H124C110 294 103 280 104 262Z")}
            {part("M104 262C106 244 128 236 150 237C156 256 154 280 146 296H124C110 294 103 280 104 262Z", cloth)}
            {band("M149 239C155 257 153 279 146 294", [[150, 266, 86]])}
            {part(limb([127, 279, 15], [135, 305, 12], [106, 313, 9]), SKIN, true)}
            {foot(106, 313, 95, 311)}
          </>
        ),
        front: (
          <>
            {part(limb([188, 282, 12], [196, 306, 10]) + hull([192, 313, 7.5], [205, 313, 7]), SKIN, true)}
            {thermometer(fade, 140, 246, 120, 230)}
          </>
        ),
      };
    // On its feet, arms out.
    default:
      return {
        back: (
          <>
            {foot(161, 313, 149, 314)}
            {foot(197, 313, 209, 314)}
            {part(limb([165, 284, 14], [161, 305, 11.5]) + limb([193, 284, 14], [197, 305, 11.5]))}
            {part("M150 214C153 190 205 190 208 214C219 234 220 272 202 288H156C138 272 139 234 150 214Z")}
            {neck(179, 206)}
            {navel(179, 244)}
            {part("M140 254C158 264 200 264 218 254C220 276 210 290 198 294C190 289 184 287 179 287C174 287 168 289 160 294C148 290 138 276 140 254Z", cloth)}
            {band("M143 257C160 266 198 266 215 257", [[151, 264, 20], [207, 264, -20]])}
            {part(limb([153, 219, 11.5], [131, 218, 10], [119, 204, 9]) + hand(117, 196, 9.5, -100, true), SKIN, true)}
            <g data-fig-wave>{part(limb([205, 219, 11.5], [227, 218, 10], [239, 204, 9]) + hand(241, 196, 9.5, -80, true), SKIN, true)}</g>
          </>
        ),
        front: thermometer(fade, 148, 236, 128, 250),
      };
  }
}

/** The outline of the head, around its own centre: full at the cheeks. */
const HEAD = "M0 -52C30 -52 54 -32 56 -4C58 22 40 50 0 50C-40 50 -58 22 -56 -4C-54 -32 -30 -52 0 -52Z";
const eye = (x: number) => (
  <g data-fig-eye>
    <ellipse cx={x} cy="4" rx="6.6" ry="7.4" className="fill-figure-ink" />
    <circle cx={x + 2.4} cy="1.2" r="2.5" className="fill-white" />
    <circle cx={x - 2.4} cy="7.2" r="1.2" opacity="0.9" className="fill-white" />
  </g>
);
const laugh = (d: string, tongue: number) => (
  <>
    <path d={d} className="fill-figure-mouth" />
    <ellipse cx="0" cy={tongue} rx="6.5" ry="3.3" className="fill-figure-blush" />
  </>
);
const ear = (side: 1 | -1) => (
  <>
    {part(circle([side * 55, 7, 10.5]))}
    <ellipse cx={side * 57.5} cy="8" rx="4" ry="5.5" opacity="0.7" className={SHADE} />
  </>
);

/** The head, drawn around its own centre: `hair` (0 to 1) is how much of it has grown, `tape` the tape round the forehead. */
function Head({ asleep, hair, more, most, tape, fade }: { asleep: boolean; hair: number; more: boolean; most: boolean; tape: boolean; fade: Fade }) {
  return (
    <g data-fig-tilt>
      {ear(-1)}
      {ear(1)}
      <path d={HEAD} className={SKIN} />
      {/* The hair comes down the forehead as it grows, parted at one side. */}
      <g clipPath="url(#fig-head)" opacity={n(0.25 + 0.6 * hair)} className="fill-figure-hair">
        <path transform={`translate(0 ${n(14 * hair - 9)})`} d="M-70 -90H70V-8C54 -27 30 -38 12 -38C6 -38 1 -35 -2 -30C-6 -36 -15 -38 -24 -37C-42 -35 -56 -24 -70 -8Z" />
      </g>
      {most && (
        <g opacity={n(0.25 + 0.6 * hair)} className="fill-figure-hair">
          <path d="M-54 -22C-64 -16 -65 -2 -58 5C-55 -4 -53 -13 -54 -22Z" />
          <path d="M54 -22C64 -16 65 -2 58 5C55 -4 53 -13 54 -22Z" />
        </g>
      )}
      <path d={HEAD} fill="url(#fig-vol)" />
      <path d="M-6 -50q4-14 14-10" strokeWidth="3" className="stroke-figure-hair" />
      {more && <path d="M3 -51q8-10 16-3" strokeWidth="3" className="stroke-figure-hair" />}
      <ellipse cx="-36" cy="22" rx="13" ry="9" fill="url(#fig-blush)" />
      <ellipse cx="36" cy="22" rx="13" ry="9" fill="url(#fig-blush)" />
      <path d="M-3.5 13q3.5 3 7 0" strokeWidth="2.5" className="stroke-figure-shade" />
      {asleep ? (
        <>
          <path d="M-29 3q7 7 14 0M15 3q7 7 14 0" strokeWidth="3" className="stroke-figure-ink" />
          <path d="M-7 25q7 5 14 0" strokeWidth="3" className="stroke-figure-mouth" />
        </>
      ) : (
        <>
          <path d="M-30 -10q8 -5 15 -1M15 -11q7 -4 15 1" strokeWidth="2.5" opacity="0.45" className="stroke-figure-hair" />
          <g data-fig-face="calm">
            {eye(-22)}
            {eye(22)}
            {laugh("M-15 21Q0 28 15 21Q13 40 0 40Q-13 40 -15 21Z", 35.5)}
          </g>
          <g data-fig-face="giggle" className="hidden">
            <path d="M-29 7q7-9 14 0M15 7q7-9 14 0" strokeWidth="3" className="stroke-figure-ink" />
            {laugh("M-18 20Q0 29 18 20Q16 43 0 43Q-16 43 -18 20Z", 38)}
          </g>
        </>
      )}
      {tape && (
        <g data-fig-tool="head" opacity={fade("head")} className="stroke-chart-3">
          <path d="M-51 -28Q0 -11 51 -28" strokeWidth="4" strokeDasharray="1 7" />
          <path d="M-51 -28Q0 -11 51 -28" strokeWidth="1" />
        </g>
      )}
    </g>
  );
}

/** How old the baby is, as the figure needs it. `age` is in days: under zero before birth, null when no birthday is known. */
export function figureAge(birth: string | null, todayStr: string) {
  const age = birth ? days(birth, todayStr) : null;
  const known = age != null && Number.isFinite(age);
  const d = known ? age : 200;
  const stage = d < 0 ? 0 : d < 90 ? 1 : d < 180 ? 2 : d < 270 ? 3 : d < 330 ? 4 : 5;
  const year = known && birth ? days(birth, yearOn(birth)) : 365;
  /** How far round the ring: through the pregnancy before birth, through the first year after. */
  const ring = !known ? 0 : d < 0 ? Math.max(0, (TERM + d) / TERM) : Math.min(1, d / year);
  return { age: known ? d : null, stage, year, ring };
}

type Chip = { type: MeasureType; at: string };
const CHIPS: Chip[] = [
  { type: "height", at: "left-0 top-0" },
  { type: "head", at: "right-0 top-0" },
  { type: "temperature", at: "bottom-0 left-0" },
  { type: "weight", at: "right-0 bottom-0" },
];
const when = (r: Measurement, todayStr: string) => {
  if (r.local_date === todayStr) return `오늘 ${r.local_time}`;
  const day = shortDate(r.local_date, todayStr);
  return day.length > 5 ? day : `${day} ${r.local_time}`;
};

/** `active`: the measurement being read beside the figure (its page): that one's chip and tool stand out. */
export function BabyFigure({ baby, todayStr, measures, to, active, className }: { baby: Baby; todayStr: string; measures: Measurements; to: (type: MeasureType) => Go; active?: MeasureType; className?: string }) {
  const fade: Fade = (type) => (active && active !== type ? 0.3 : undefined);
  const { age, stage, year, ring } = figureAge(baby.birth_date, todayStr);
  const born = age == null || age >= 0;
  const boy = baby.sex === "male";
  const line = boy ? "stroke-chart-2" : "stroke-chart-1";
  const pose = POSE[stage]!;
  const d = age ?? 200;
  const within = Math.min(1, (d - FROM[stage]!) / (FROM[stage + 1]! - FROM[stage]!));
  const k = stage === 0 ? 1 : SIZE[stage]! * (0.95 + 0.1 * within);
  const grown = Math.max(0, Math.min(1, d / 365));
  const at = (x: number, y: number): [number, number] => [FOOT[0] + k * (x - FOOT[0]), FOOT[1] + k * (y - FOOT[1])];
  const [hx, hy, turn, hs] = pose.head;
  const tape = at(hx + 51 * hs, hy - 28 * hs);
  const top = at(hx, pose.top);
  const thermo = at(...pose.thermo);
  const { back, front } = body(stage, boy ? "fill-figure-boy" : "fill-figure-girl", fade);
  /** The hundredth day, on the ring (the first day is day one). */
  const hundred = (99 / year) * 2 * Math.PI;
  const mark: [number, number] = [179 + 140 * Math.sin(hundred), 200 - 140 * Math.cos(hundred)];

  const said = age == null ? null : babyAge(baby.birth_date!, todayStr)?.split(" · ") ?? null;
  const pill: [string, string | null] | null =
    age == null ? null : age < 0 ? ["태어나기 전", `예정일까지 ${-age}일`] : [said?.[0] ?? "", age < year ? `돌까지 ${year - age}일` : age === year ? "오늘이 돌이에요" : (said?.[1] ?? null)];
  const weight = measures.weight.at(-1);
  const gained = born && weight && baby.birth_weight_g != null ? weight.value - baby.birth_weight_g : null;

  return (
    <section data-baby-figure data-stage={stage} className={cn("@container relative mx-auto", className)}>
      {/* The disc: a raised surface (out to the ring's outer edge, r 143 of the drawing below), with the shadow of what floats over the page. */}
      <span data-fig-disc aria-hidden="true" className="bg-card absolute top-[13.38%] left-[10.06%] aspect-square w-[79.89%] rounded-full shadow-xl" />
      <svg data-glance viewBox="0 0 358 426" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round" className="absolute inset-0 size-full overflow-visible">
        <defs>
          <radialGradient id="fig-vol" cx="0.36" cy="0.26" r="0.82">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.4" className="text-white" />
            <stop offset="0.45" stopColor="currentColor" stopOpacity="0" className="text-white" />
            <stop offset="0.7" stopColor="currentColor" stopOpacity="0" className="text-figure-mouth" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0.12" className="text-figure-mouth" />
          </radialGradient>
          <radialGradient id="fig-blush">
            <stop offset="0.3" stopColor="currentColor" stopOpacity="0.95" className="text-figure-blush" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" className="text-figure-blush" />
          </radialGradient>
          <clipPath id="fig-head">
            <path d={HEAD} />
          </clipPath>
          <radialGradient id="fig-cast">
            <stop offset="0.35" stopColor="currentColor" stopOpacity="0.3" className="text-figure-ink" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" className="text-figure-ink" />
          </radialGradient>
        </defs>
        {/* The floor, seen from a little above: its far edge is the curve. */}
        {born && <path d="M62.4 272A170 46 0 0 1 295.6 272A137 137 0 0 1 62.4 272Z" className="fill-muted" />}
        <circle cx="179" cy="200" r="140" strokeWidth="6" className="stroke-border" />
        {ring > 0 && (
          <circle data-draw cx="179" cy="200" r="140" strokeWidth="6" pathLength="100" strokeDasharray="100" strokeDashoffset={n(100 - ring * 100)} transform="rotate(-90 179 200)" className={line} />
        )}
        {born && age != null && (
          <>
            <circle cx={n(mark[0])} cy={n(mark[1])} r="5" strokeWidth="3" className={cn("fill-card", line)} />
            <text x={n(mark[0]) + 9} y={n(mark[1]) + 4.5} fontSize="13" className="fill-muted-foreground">
              백일
            </text>
          </>
        )}
        {born && (
          <g strokeWidth="2" className="stroke-chart-3">
            <g data-fig-tool="height" opacity={fade("height")}>
              <path d="M22 86V322" />
              <path d="M22 110h7M22 133h7M22 156h7M22 179h7M22 202h7M22 225h7M22 248h7M22 271h7M22 294h7" />
              <path d={`M22 ${n(top[1])}H${n(top[0] - 8)}M22 322H98`} strokeDasharray="2 6" />
            </g>
            <path opacity={fade("temperature")} d={`M${n(thermo[0])} ${n(thermo[1])}Q${n(thermo[0] - 40)} ${n(thermo[1] + 40)} 52 348`} strokeDasharray="2 6" />
            <path opacity={fade("head")} d={`M${n(tape[0])} ${n(tape[1])}Q${n(tape[0] + 50)} ${n(tape[1] - 14)} 302 80`} strokeDasharray="2 6" />
            {/* The scale: a plate lying on the floor, with its own shadow there. */}
            <ellipse cx="179" cy="331" rx="86" ry="11" fill="url(#fig-cast)" stroke="none" />
            <g data-fig-tool="weight" opacity={fade("weight")}>
              <path d="M257 324Q300 326 306 348" strokeDasharray="2 6" />
              <path d="M101 321A78 10 0 0 0 257 321V326A78 10 0 0 1 101 326Z" className="fill-card" />
              <ellipse cx="179" cy="321" rx="78" ry="10" className="fill-card" />
            </g>
          </g>
        )}
        {/* What the baby casts on the scale. It stays down while the baby rises. */}
        {pose.shadow[1] > 0 && (
          <g transform={`translate(${FOOT[0]} ${FOOT[1]}) scale(${n(k * 100) / 100}) translate(${-FOOT[0]} ${-FOOT[1]})`}>
            <ellipse data-fig-shadow cx={pose.shadow[0]} cy="321" rx={pose.shadow[1]} ry="6" fill="url(#fig-cast)" />
          </g>
        )}
        <g data-fig-bob>
          <g transform={`translate(${FOOT[0]} ${FOOT[1]}) scale(${n(k * 100) / 100}) translate(${-FOOT[0]} ${-FOOT[1]})`}>
            {born && <ellipse cx={hx + 7} cy={hy + 12} rx={66 * hs} ry={62 * hs} fill="url(#fig-cast)" opacity="0.5" />}
            {back}
            <g transform={`translate(${hx} ${hy}) rotate(${turn}) scale(${hs})`}>
              <Head asleep={stage === 0} hair={grown} more={d >= 120} most={d >= 270} tape={born} fade={fade} />
            </g>
            {front}
          </g>
        </g>
      </svg>
      {stage > 0 && <button type="button" data-fig-tickle aria-label={`${baby.name} 간지럽히기`} className="absolute top-1/4 left-1/3 h-1/2 w-1/3 rounded-xl outline-none focus-visible:ring-2" />}
      {pill && (
        <p data-fig-age className="bg-card absolute top-8 left-1/2 z-10 grid -translate-x-1/2 justify-items-center rounded-xl border px-3 py-1 shadow-md whitespace-nowrap tabular-nums @max-[20rem]:px-1">
          <span className="text-base font-semibold">{pill[0]}</span>
          {pill[1] && <span className="text-muted-foreground text-[13px]">{pill[1]}</span>}
        </p>
      )}
      {CHIPS.map(({ type, at: corner }) => {
        const last = measures[type].at(-1);
        const high = last != null && type === "temperature" && last.value >= HIGH_TEMP_C;
        return (
          <Act key={type} go={to(type)} data-nav data-to={type} data-fig-chip={type} aria-current={active === type ? "page" : undefined} className={cn("bg-card hover:bg-muted focus-visible:bg-muted absolute grid w-26 rounded-lg border p-2 text-left shadow-md outline-none @max-[20rem]:w-24", active === type && "border-chart-3", corner)}>
            <span className="text-muted-foreground text-[13px]">{TYPE_NAME[type]}</span>
            {last ? (
              <>
                <span className={cn("text-base font-semibold whitespace-nowrap tabular-nums", high && "text-destructive")}>{measureText(type, last.value)}</span>
                {high && <span className="text-destructive text-[13px] font-medium">{HIGH_TEMP_C}℃ 이상</span>}
                <span className="text-muted-foreground text-[13px] whitespace-nowrap tabular-nums">{when(last, todayStr)}</span>
              </>
            ) : (
              <span className="text-muted-foreground text-[15px]">기록 없음</span>
            )}
          </Act>
        );
      })}
      {gained != null && (
        <p className="absolute bottom-3 left-1/2 grid -translate-x-1/2 justify-items-center whitespace-nowrap">
          <span className="text-muted-foreground text-[13px]">태어났을 때보다</span>
          <span className="text-base font-semibold tabular-nums">{gramsDelta(gained)}</span>
        </p>
      )}
    </section>
  );
}
