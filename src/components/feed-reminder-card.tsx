import { Bell, BellOff } from 'lucide-react'
import { toast } from 'sonner'

import { useRecordSheet } from '@/components/record-sheet'
import { actions, useCurrent } from '@/data/store'
import { useFeedReminder } from '@/hooks/use-feed-reminder'
import { hhmm, hm, recordDetail, recordTitle } from '@/lib/format'

/** 오늘 탭의 수유 알림: 평소엔 한 줄, 시간이 되면 카드로 */
export function FeedReminderCard({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { status, now, baby } = useFeedReminder(15_000)
  const { state } = useCurrent()
  const open = useRecordSheet()
  if (!status || !baby) return null

  const { phase, lastFeed, effectiveDueAt } = status
  if (phase === 'off' || phase === 'none' || phase === 'feeding' || !lastFeed || !effectiveDueAt) return null

  const line = 'tnum flex w-full items-center gap-2 px-1 text-left text-[13px] text-muted-foreground'

  if (phase === 'sleeping') {
    return (
      <button type="button" onClick={onOpenSettings} className={line}>
        <BellOff className="size-3.5" />
        자는 중이라 알림을 쉬고 있어요
        <span className="text-border">|</span>
        예정 {hhmm(effectiveDueAt.toISOString())}
      </button>
    )
  }

  if (phase === 'waiting' || phase === 'soon') {
    const left = (effectiveDueAt.getTime() - now) / 1000
    return (
      <button type="button" onClick={onOpenSettings} className={line}>
        <Bell className={phase === 'soon' ? 'size-3.5 text-feed' : 'size-3.5'} />
        다음 수유 <span className="font-semibold text-foreground">{hhmm(effectiveDueAt.toISOString())}</span>
        <span className="text-border">|</span>
        <span className={phase === 'soon' ? 'font-medium text-feed' : undefined}>{hm(Math.max(60, left))} 남음</span>
      </button>
    )
  }

  // due
  const since = (now - new Date(lastFeed.at).getTime()) / 1000
  const detail = recordDetail(lastFeed)
  const snooze = () => {
    const until = new Date(now + 15 * 60000).toISOString()
    actions.setFeedReminder(baby.id, { snoozedUntil: until })
    toast(`${hhmm(until)}에 다시 알려 드릴게요`)
  }
  const startBreast = () => {
    if (state.activeFeeding) return
    actions.startFeeding(
      lastFeed.method === 'breast' && (lastFeed.leftSec ?? 0) > (lastFeed.rightSec ?? 0) ? 'right' : 'left',
    )
  }

  return (
    <section className="rounded-xl border border-feed/45 bg-feed-soft/70 dark:bg-feed-soft" role="alert">
      <div className="flex items-start justify-between gap-3 px-4 pt-3.5">
        <div>
          <p className="flex items-center gap-1.5 text-[16px] font-semibold">
            <Bell className="size-4 text-feed" />
            수유 시간이에요
          </p>
          <p className="tnum mt-0.5 text-[13px] text-muted-foreground">
            마지막 {recordTitle(lastFeed)} {hhmm(lastFeed.at)}
            {detail && ` · ${detail}`}
          </p>
        </div>
        <span className="tnum shrink-0 pt-0.5 text-[13px] font-semibold text-feed">{hm(since)} 지남</span>
      </div>
      <div className="grid grid-cols-3 gap-2 p-3 pt-3">
        <button
          type="button"
          onClick={snooze}
          className="h-11 rounded-lg border border-transparent bg-card text-[14px] font-medium active:bg-accent"
        >
          15분 뒤
        </button>
        <button
          type="button"
          onClick={startBreast}
          className="h-11 rounded-lg bg-foreground text-[14px] font-semibold text-background active:scale-[0.98]"
        >
          모유 시작
        </button>
        <button
          type="button"
          onClick={() => open({ kind: 'feed', preset: { method: 'formula' } })}
          className="h-11 rounded-lg bg-foreground text-[14px] font-semibold text-background active:scale-[0.98]"
        >
          분유 기록
        </button>
      </div>
    </section>
  )
}
