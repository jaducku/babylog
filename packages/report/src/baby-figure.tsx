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
/** Where the head is in each posture (x, y, turn, size), the top of the figure, and the thermometer's end. */
const POSE: { head: [number, number, number, number]; top: number; thermo: [number, number] }[] = [
  { head: [158, 204, -18, 0.8], top: 162, thermo: [100, 228] },
  { head: [179, 204, 0, 1], top: 152, thermo: [118, 250] },
  { head: [160, 246, -4, 1], top: 194, thermo: [104, 288] },
  { head: [179, 172, 0, 1], top: 120, thermo: [118, 230] },
  { head: [206, 230, 6, 1], top: 178, thermo: [120, 230] },
  { head: [179, 152, 0, 1], top: 100, thermo: [128, 250] },
];
/** The figure stands on the scale here, and grows from this point. */
const FOOT: [number, number] = [179, 322];
const n = (v: number) => Math.round(v * 10) / 10;

const SKIN = "fill-figure-skin";
const SHADE = "fill-figure-shade";
const limb = (d: string, w: number) => <path d={d} strokeWidth={w} className="stroke-figure-shade" />;
const dot = (x: number, y: number, r: number, className = SHADE) => <circle cx={x} cy={y} r={r} className={className} />;
/** How strongly a tool is drawn: the others step back when one measurement is being read. */
type Fade = (type: MeasureType) => number | undefined;
const thermometer = (fade: Fade, bx: number, by: number, tx: number, ty: number) => (
  <g data-fig-tool="temperature" opacity={fade("temperature")} className="stroke-chart-3">
    <path d={`M${bx} ${by}L${tx} ${ty}`} strokeWidth="5" />
    <circle cx={bx} cy={by} r="4" className="fill-chart-3" />
  </g>
);
const sole = (side: "l" | "r", x: number, y: number, turn: number) => (
  <g data-fig-kick={side}>
    <g transform={`rotate(${turn} ${x} ${y})`}>
      <ellipse cx={x} cy={y} rx="15" ry="18" className={SKIN} />
      <ellipse cx={x} cy={y + 4} rx="7" ry="9" className="fill-figure-blush" />
    </g>
  </g>
);

/** What of a posture lies behind the head, and what lies in front of it. The diaper (or the wrap) takes `cloth`. */
function body(stage: number, cloth: string, fade: Fade): { back: ReactNode; front: ReactNode } {
  switch (stage) {
    case 0:
      return {
        back: (
          <>
            <circle cx="179" cy="226" r="92" opacity="0.35" className="fill-figure-blush" />
            <ellipse cx="204" cy="252" rx="46" ry="36" transform="rotate(24 204 252)" className={SKIN} />
            <ellipse cx="178" cy="284" rx="24" ry="16" transform="rotate(-20 178 284)" className={SHADE} />
            {dot(156, 294, 10, SKIN)}
          </>
        ),
        front: (
          <>
            {limb("M192 238Q172 248 174 262", 18)}
            {dot(174, 265, 9)}
          </>
        ),
      };
    case 1:
      return {
        back: <ellipse cx="179" cy="272" rx="46" ry="52" className={cloth} />,
        front: (
          <>
            <path d="M139 264Q186 290 217 252" strokeWidth="5" opacity="0.8" className="stroke-white" />
            {thermometer(fade, 142, 263, 118, 250)}
          </>
        ),
      };
    case 2:
      return {
        back: (
          <>
            {dot(290, 272, 11)}
            <ellipse cx="230" cy="290" rx="52" ry="30" className={SKIN} />
            <ellipse cx="256" cy="284" rx="30" ry="28" className={cloth} />
          </>
        ),
        front: (
          <>
            {limb("M150 298L130 312", 22)}
            {limb("M188 300L198 312", 22)}
            {thermometer(fade, 124, 300, 104, 288)}
          </>
        ),
      };
    case 3:
      return {
        back: (
          <>
            {limb("M160 300L134 306", 28)}
            {limb("M198 300L224 306", 28)}
            <ellipse cx="179" cy="264" rx="44" ry="50" className={SKIN} />
            <ellipse cx="179" cy="227" rx="34" ry="8" className={SHADE} />
            <path d="M137 280C156 290 202 290 221 280C222 300 212 312 200 316H158C146 312 136 300 137 280Z" className={cloth} />
            {sole("l", 130, 304, -20)}
            {sole("r", 228, 304, 20)}
            {limb("M146 238Q124 252 136 270", 19)}
            {dot(138, 274, 11)}
            <g data-fig-wave>
              {limb("M212 238Q240 232 246 208", 19)}
              {dot(247, 202, 12)}
            </g>
          </>
        ),
        front: thermometer(fade, 140, 244, 118, 230),
      };
    case 4:
      return {
        back: (
          <>
            {limb("M100 298L88 306", 18)}
            {limb("M164 280L156 310", 20)}
            <ellipse cx="152" cy="266" rx="48" ry="30" className={SKIN} />
            <ellipse cx="124" cy="262" rx="29" ry="29" className={cloth} />
            {limb("M116 284L124 310", 26)}
          </>
        ),
        front: (
          <>
            {limb("M186 284L196 310", 21)}
            {thermometer(fade, 140, 246, 120, 230)}
          </>
        ),
      };
    default:
      return {
        back: (
          <>
            {limb("M163 282L160 306", 24)}
            {limb("M195 282L198 306", 24)}
            <ellipse cx="156" cy="314" rx="16" ry="9" className={SKIN} />
            <ellipse cx="202" cy="314" rx="16" ry="9" className={SKIN} />
            <ellipse cx="179" cy="242" rx="40" ry="44" className={SKIN} />
            <ellipse cx="179" cy="207" rx="32" ry="8" className={SHADE} />
            <path d="M141 252C158 262 200 262 217 252C219 276 208 290 196 292H162C150 290 139 276 141 252Z" className={cloth} />
            {limb("M146 226Q126 224 116 206", 19)}
            {dot(115, 202, 11)}
            <g data-fig-wave>
              {limb("M212 226Q232 224 242 206", 19)}
              {dot(243, 202, 11)}
            </g>
          </>
        ),
        front: thermometer(fade, 148, 236, 128, 250),
      };
  }
}

const eye = (x: number) => (
  <g data-fig-eye>
    <circle cx={x} cy="4" r="7" className="fill-figure-ink" />
    <circle cx={x + 2.5} cy="1.5" r="2.4" className="fill-white" />
    <circle cx={x - 2.5} cy="7" r="1.1" className="fill-white" />
  </g>
);
const laugh = (d: string, tongue: number) => (
  <>
    <path d={d} className="fill-figure-mouth" />
    <ellipse cx="0" cy={tongue} rx="6.5" ry="3.3" className="fill-figure-blush" />
  </>
);

/** The head, drawn around its own centre: `hair` (0 to 1) is how much of it has grown, `tape` the tape round the forehead. */
function Head({ asleep, hair, more, most, tape, fade }: { asleep: boolean; hair: number; more: boolean; most: boolean; tape: boolean; fade: Fade }) {
  return (
    <g data-fig-tilt>
      {dot(-55, 6, 9)}
      {dot(55, 6, 9)}
      <ellipse cx="0" cy="0" rx="56" ry="52" className={SKIN} />
      <g opacity={n(0.2 + 0.6 * hair)} className="fill-figure-hair">
        <path transform={`translate(0 -52) scale(1 ${n(0.7 + 0.6 * hair)}) translate(0 52)`} d="M-46 -22C-38 -42 -20 -51 0 -51C20 -51 38 -42 46 -22C30 -34 16 -38 0 -38C-16 -38 -30 -34 -46 -22Z" />
        {most && (
          <>
            <ellipse cx="-50" cy="-14" rx="7" ry="13" transform="rotate(18 -50 -14)" />
            <ellipse cx="50" cy="-14" rx="7" ry="13" transform="rotate(-18 50 -14)" />
          </>
        )}
      </g>
      <path d="M-6 -50q4-14 14-10" strokeWidth="3" className="stroke-figure-hair" />
      {more && <path d="M3 -51q8-10 16-3" strokeWidth="3" className="stroke-figure-hair" />}
      <ellipse cx="-36" cy="22" rx="11" ry="7" className="fill-figure-blush" />
      <ellipse cx="36" cy="22" rx="11" ry="7" className="fill-figure-blush" />
      {asleep ? (
        <>
          <path d="M-29 3q7 7 14 0M15 3q7 7 14 0" strokeWidth="3" className="stroke-figure-ink" />
          <path d="M-8 24q8 6 16 0" strokeWidth="3" className="stroke-figure-mouth" />
        </>
      ) : (
        <>
          <g data-fig-face="calm">
            {eye(-22)}
            {eye(22)}
            {laugh("M-15 20Q0 27 15 20Q13 39 0 39Q-13 39 -15 20Z", 34.5)}
          </g>
          <g data-fig-face="giggle" className="hidden">
            <path d="M-29 7q7-9 14 0M15 7q7-9 14 0" strokeWidth="3" className="stroke-figure-ink" />
            {laugh("M-18 19Q0 28 18 19Q16 42 0 42Q-16 42 -18 19Z", 37)}
          </g>
        </>
      )}
      {tape && (
        <g data-fig-tool="head" opacity={fade("head")} className="stroke-chart-3">
          <path d="M-50 -24Q0 -6 50 -24" strokeWidth="4" strokeDasharray="1 7" />
          <path d="M-50 -24Q0 -6 50 -24" strokeWidth="1" />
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
  const tape = at(hx + 50 * hs, hy - 24 * hs);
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
      <svg data-glance viewBox="0 0 358 426" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round" className="absolute inset-0 size-full overflow-visible">
        <circle cx="179" cy="200" r="140" strokeWidth="6" className="fill-muted stroke-border" />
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
              <path d={`M22 ${n(top[1])}H${n(top[0] - 8)}M22 322H104`} strokeDasharray="2 6" />
            </g>
            <path opacity={fade("temperature")} d={`M${n(thermo[0])} ${n(thermo[1])}Q${n(thermo[0] - 40)} ${n(thermo[1] + 40)} 52 348`} strokeDasharray="2 6" />
            <path opacity={fade("head")} d={`M${n(tape[0])} ${n(tape[1])}Q${n(tape[0] + 50)} ${n(tape[1] - 14)} 302 80`} strokeDasharray="2 6" />
            <g data-fig-tool="weight" opacity={fade("weight")}>
              <path d="M252 327Q300 328 306 348" strokeDasharray="2 6" />
              <rect x="104" y="322" width="150" height="10" rx="5" className="fill-card" />
            </g>
          </g>
        )}
        <g data-fig-bob>
          <g transform={`translate(${FOOT[0]} ${FOOT[1]}) scale(${n(k * 100) / 100}) translate(${-FOOT[0]} ${-FOOT[1]})`}>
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
        <p data-fig-age className="bg-card absolute top-8 left-1/2 z-10 grid -translate-x-1/2 justify-items-center rounded-xl border px-3 py-1 whitespace-nowrap tabular-nums @max-[20rem]:px-1">
          <span className="text-base font-semibold">{pill[0]}</span>
          {pill[1] && <span className="text-muted-foreground text-[13px]">{pill[1]}</span>}
        </p>
      )}
      {CHIPS.map(({ type, at: corner }) => {
        const last = measures[type].at(-1);
        const high = last != null && type === "temperature" && last.value >= HIGH_TEMP_C;
        return (
          <Act key={type} go={to(type)} data-nav data-to={type} data-fig-chip={type} aria-current={active === type ? "page" : undefined} className={cn("bg-card hover:bg-muted/40 focus-visible:bg-muted/40 absolute grid w-26 rounded-lg border p-2 text-left outline-none @max-[20rem]:w-24", active === type && "border-chart-3", corner)}>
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
