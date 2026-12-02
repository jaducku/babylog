import { toast } from 'sonner'

import { MemberChip } from '@/components/member-chip'
import { useRecordSheet } from '@/components/record-sheet'
import { actions, useCurrent } from '@/data/store'
import { useNow } from '@/hooks/use-now'
import { clock, hhmm, hm } from '@/lib/format'

/** 진행 중인 잠. 가족 누구의 화면에도 똑같이 보인다. */
export function SleepBanner() {
  const { state } = useCurrent()
  const as = state.activeSleep
  const now = useNow(1000)
  const open = useRecordSheet()
  if (!as) return null

  const sec = Math.max(0, Math.round((now - new Date(as.startedAt).getTime()) / 1000))
  const starter = state.members.find((m) => m.id === as.startedBy)

  const wake = () => {
    const rec = actions.stopSleep()
    if (rec && rec.kind === 'sleep') {
      toast(`${hm(sec)} 잤어요`, {
        action: { label: '고치기', onClick: () => open({ record: rec }) },
      })
    } else {
      toast('1분이 안 돼서 기록하지 않았어요')
    }
  }

  const earlier = (min: number) => {
    actions.adjustSleepStart(new Date(new Date(as.startedAt).getTime() - min * 60000).toISOString())
  }

  return (
    <section className="rounded-xl border border-sleep/35 bg-sleep-soft/60 dark:bg-sleep-soft">
      <div className="flex items-center justify-between px-4 pt-3.5">
        <div className="flex items-center gap-2 text-[13px] font-medium text-sleep">
          <span className="size-2 rounded-full bg-sleep" />
          자는 중
          <span className="tnum font-normal text-muted-foreground">· {hhmm(as.startedAt)} 잠듦</span>
        </div>
        <MemberChip member={starter} />
      </div>

      <div className="tnum px-4 pt-1 text-[40px] leading-tight font-semibold tracking-tight">{clock(sec)}</div>

      <div className="flex items-center gap-2 p-3 pt-2">
        <div className="flex flex-1 items-center gap-1 text-[12px] text-muted-foreground">
          <span className="mr-1">잠든 시각</span>
          {[5, 10].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => earlier(m)}
              className="tnum h-8 rounded-full border bg-card px-2.5 font-medium text-foreground active:bg-accent"
            >
              −{m}분
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => actions.cancelSleep()}
          className="h-11 rounded-lg px-3 text-[13px] text-muted-foreground active:bg-accent"
        >
          취소
        </button>
        <button
          type="button"
          onClick={wake}
          className="h-11 rounded-lg bg-foreground px-5 text-[15px] font-semibold text-background active:scale-[0.98]"
        >
          깼어요
        </button>
      </div>
    </section>
  )
}
