import { joinList } from '@shared/i18n'
import type { BrowserProfile, VerificationSite } from '@shared/types'
import { useT } from '../i18n'
import { api, sysText } from '../store'
import { Banner, Button } from './ui'

export function BrowserAccessWarning({ site, profiles, busy, setBusy, setProfiles, setError }: {
  site?: VerificationSite
  profiles: BrowserProfile[] | null
  busy: string | null
  setBusy: (busy: string | null) => void
  setProfiles: (profiles: BrowserProfile[]) => void
  setError: (message: string | null) => void
}) {
  const t = useT()
  const blocked = [...new Map(profiles?.filter((p) => p.blocked).map((p) => [p.browser, p])).values()]
  if (!blocked.length) return null
  const browsers = joinList(blocked.map((p) => p.browser))

  const chooseFolder = async (id: string): Promise<void> => {
    setBusy('folder')
    setError(null)
    try {
      const detected = await (site === undefined ? api.auth.chooseBrowserFolder(id) : api.auth.chooseBrowserFolder(id, site))
      if (detected) setProfiles(detected)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const message = site === 'youtube'
    ? t('authErr.noPermission', { browser: browsers })
    : t(sysText.isMac ? 'login.macBlocked' : 'login.blocked', { browsers })
  if (!sysText.isMac) return <Banner tone="warn">{message}</Banner>
  const label = t('login.chooseBrowserFolder')
  return (
    <Banner tone="warn" actions={
      <div className="flex max-w-[55%] flex-wrap justify-end gap-1.5">
        {blocked.map((p) => (
          <Button key={p.id} size="sm" disabled={busy !== null}
            aria-label={blocked.length > 1 ? `${label} · ${p.browser}` : undefined}
            onClick={() => void chooseFolder(p.id)}>
            {blocked.length > 1 ? p.browser : label}
          </Button>
        ))}
      </div>
    }>
      {message}
    </Banner>
  )
}
