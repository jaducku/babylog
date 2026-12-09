import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer'
import { Switch } from '@/components/ui/switch'
import { actions, useCurrent } from '@/data/store'
import { notifyPermission, notifySupport, requestNotify, showNotification } from '@/lib/notify'
import { INTERVAL_OPTIONS, LEAD_OPTIONS, reminderOf } from '@/lib/reminder'
import { cn } from '@/lib/utils'

/** 수유 알림 설정. 간격은 가족 공유, 기기 알림은 이 기기에만. */
export function ReminderSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>수유 알림</DrawerTitle>
          <DrawerDescription>마지막 수유를 시작한 시각부터 세요</DrawerDescription>
        </DrawerHeader>
        {open && <ReminderSettings />}
      </DrawerContent>
    </Drawer>
  )
}

function ReminderSettings() {
  const { baby, prefs } = useCurrent()
  // 권한 상태는 브라우저가 들고 있으므로, 요청 후 다시 그리기 위한 값
  const [perm, setPerm] = useState(notifyPermission())
  if (!baby) return null
  const r = reminderOf(baby)
  const set = (p: Parameters<typeof actions.setFeedReminder>[1]) => actions.setFeedReminder(baby.id, p)
  const support = notifySupport()

  const enableDevice = async () => {
    const p = await requestNotify()
    setPerm(p)
    if (p === 'granted') {
      actions.setNotify(true)
      showNotification('알림이 켜졌어요', `${baby.name} 수유 시간이 되면 이렇게 알려 드릴게요`, 'test')
    }
  }

  return (
    <div className="flex flex-col gap-5 overflow-y-auto px-5 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <label className="flex items-center justify-between rounded-xl border bg-card px-4 py-3.5">
        <span className="text-[16px] font-semibold">알림 켜기</span>
        <Switch checked={r.enabled} onCheckedChange={(v) => set({ enabled: v })} />
      </label>

      <div className={cn('flex flex-col gap-5 transition-opacity', !r.enabled && 'pointer-events-none opacity-40')}>
        <Group title="간격" scope="가족 모두">
          <div className="grid grid-cols-5 gap-1.5">
            {INTERVAL_OPTIONS.map((m) => (
              <Choice key={m} on={r.intervalMin === m} onClick={() => set({ intervalMin: m })}>
                {m % 60 ? `${Math.floor(m / 60)}.5` : m / 60}
                <span className="text-[11px] opacity-70">시간</span>
              </Choice>
            ))}
          </div>
        </Group>

        <Group title="미리 알림" scope="가족 모두">
          <div className="grid grid-cols-3 gap-1.5">
            {LEAD_OPTIONS.map((m) => (
              <Choice key={m} on={r.leadMin === m} onClick={() => set({ leadMin: m })}>
                {m ? `${m}분 전` : '정각에만'}
              </Choice>
            ))}
          </div>
        </Group>

        <label className="flex items-start justify-between gap-4">
          <span className="flex flex-col gap-0.5">
            <span className="text-[15px] font-medium">자는 동안엔 알리지 않기</span>
            <span className="text-[12px] leading-relaxed text-muted-foreground">
              수면 타이머가 돌고 있으면 쉬어요. 신생아는 깨워서 먹여야 할 때도 있으니 소아과 안내를 따르세요.
            </span>
          </span>
          <Switch
            className="mt-0.5"
            checked={r.skipWhileSleeping}
            onCheckedChange={(v) => set({ skipWhileSleeping: v })}
          />
        </label>

        <Group title="이 기기 알림" scope="이 기기만">
          <div className="rounded-xl border bg-card px-4 py-3.5">
            {support === 'ios-browser' ? (
              <Note>
                아이폰은 Safari의 <b className="font-semibold text-foreground">공유 → 홈 화면에 추가</b>로 설치한 뒤 그
                아이콘으로 열어야 알림을 받을 수 있어요. 지금은 앱 안에서만 알려 드려요.
              </Note>
            ) : support === 'unsupported' ? (
              <Note>이 브라우저는 알림을 지원하지 않아요. 앱 안에서만 알려 드려요.</Note>
            ) : perm === 'denied' ? (
              <Note>알림이 차단되어 있어요. 브라우저 설정에서 이 사이트의 알림을 허용해 주세요.</Note>
            ) : perm === 'granted' ? (
              <div className="flex flex-col gap-3">
                <label className="flex items-center justify-between">
                  <span className="text-[15px] font-medium">휴대폰 알림 받기</span>
                  <Switch checked={prefs.notify} onCheckedChange={(v) => actions.setNotify(v)} />
                </label>
                <Button
                  variant="outline"
                  size="sm"
                  className="self-start"
                  onClick={() => showNotification(`${baby.name} 수유 시간이에요`, '알림 미리 보기', 'test')}
                >
                  알림 미리 보기
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <Note>앱을 보고 있지 않을 때도 휴대폰 알림으로 알려 드려요.</Note>
                <Button onClick={enableDevice}>이 기기에 알림 받기</Button>
              </div>
            )}
          </div>
          <p className="px-1 text-[12px] leading-relaxed text-muted-foreground">
            지금은 앱이 열려 있거나 백그라운드에 남아 있을 때만 알림이 와요. 앱을 완전히 닫아도 오게 하려면 서버 연결이
            필요해요.
          </p>
        </Group>
      </div>
    </div>
  )
}

function Group({ title, scope, children }: { title: string; scope: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between px-1">
        <h3 className="text-[13px] font-semibold text-muted-foreground">{title}</h3>
        <span className="text-[11px] text-muted-foreground">{scope}</span>
      </div>
      {children}
    </section>
  )
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'tnum flex h-11 items-baseline justify-center gap-0.5 rounded-md border pt-3 text-[15px] font-semibold transition-colors',
        on ? 'border-foreground bg-foreground text-background' : 'bg-card',
      )}
    >
      {children}
    </button>
  )
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-[13px] leading-relaxed text-muted-foreground">{children}</p>
}

