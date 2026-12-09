import { useEffect, useMemo } from 'react'
import { toast } from 'sonner'

import { useCurrent } from '@/data/store'
import { useNow } from '@/hooks/use-now'
import { hhmm, hm, recordDetail, recordTitle } from '@/lib/format'
import { showNotification, vibrate } from '@/lib/notify'
import { feedReminderStatus } from '@/lib/reminder'

const SENT_KEY = 'babylog:reminder-sent:v1'

function sentKeys(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SENT_KEY) ?? '[]')
  } catch {
    return []
  }
}

function markSent(key: string) {
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify([...sentKeys().slice(-30), key]))
  } catch {
    // 무시
  }
}

/** 현재 아기의 수유 알림 상태 (화면용) */
export function useFeedReminder(intervalMs = 20_000) {
  const { state, baby } = useCurrent()
  const now = useNow(intervalMs)
  const status = useMemo(() => (baby ? feedReminderStatus(state, baby, now) : null), [state, baby, now])
  return { status, now, baby }
}

/**
 * 알림 시각이 되면 이 기기에 한 번씩 알린다.
 * 앱이 열려 있거나 백그라운드에 살아 있는 동안만 동작한다.
 * (앱이 완전히 닫힌 경우는 Supabase 연결 후 서버 푸시로 처리)
 */
export function useFeedReminderNotifier() {
  const { status, now, baby } = useFeedReminder()
  const { prefs } = useCurrent()

  useEffect(() => {
    if (!status || !baby || !status.lastFeed) return
    if (status.phase !== 'soon' && status.phase !== 'due') return

    const key = `${status.lastFeed.id}:${status.phase}:${status.effectiveDueAt?.toISOString()}`
    if (sentKeys().includes(key)) return
    markSent(key)

    const last = status.lastFeed
    const lastText = `마지막 ${recordTitle(last)} ${hhmm(last.at)}${recordDetail(last) ? ` (${recordDetail(last)})` : ''}`
    const title =
      status.phase === 'due'
        ? `${baby.name} 수유 시간이에요`
        : `${hm((status.effectiveDueAt!.getTime() - now) / 1000)} 뒤 수유 시간이에요`
    const body = `${lastText} · ${hm((now - new Date(last.at).getTime()) / 1000)} 지났어요`

    vibrate()
    if (document.visibilityState === 'visible') {
      toast(title, { description: body })
    } else if (prefs.notify) {
      showNotification(title, body, `feed-${baby.id}`)
    }
  }, [status, now, baby, prefs.notify])
}
