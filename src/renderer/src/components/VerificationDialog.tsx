import { useCallback, useEffect, useState } from 'react'
import { Loader2, ShieldAlert } from 'lucide-react'
import type { Site, VerificationRequest } from '@shared/types'
import { useT } from '../i18n'
import { siteName } from '../sites'
import { api, useStore } from '../store'
import { YtLoginDialog } from './YtAccounts'
import { Banner, Button, Modal, ModalFooter, ModalHeader } from './ui'

function VerificationDialog({ request }: { request: VerificationRequest }) {
  const t = useT()
  const [importing, setImporting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const accounts = useStore((s) => request.site === 'youtube' ? s.ytAccounts?.accounts : s.dyAccounts?.accounts)
  const account = accounts?.find((a) => a.id === request.account)?.name
  const close = useCallback(() => void api.verification.dismiss(request.id), [request.id])
  const cancelParsing = request.parsing ? () => void api.verification.cancelParsing(request.id) : undefined

  useEffect(() => {
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      close()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [close])

  if (importing) return <YtLoginDialog verification={{ id: request.id, close, cancelParsing }} />
  const closeControl = busy ? undefined : close

  const start = async (): Promise<void> => {
    setError(null)
    setBusy(true)
    try {
      if (request.site === 'youtube') await api.verification.openYoutube(request.id)
      else await api.verification.verifyDouyin(request.id)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal onClose={closeControl}>
      <ModalHeader
        icon={ShieldAlert}
        title={t('download.verificationRequired', { site: siteName(request.site, t) })}
        subtitle={account}
        onClose={closeControl}
      />
      <div className="flex flex-col gap-3 px-6 pt-4 text-sm text-muted">
        {request.site === 'youtube' && <p>{t('download.verificationYoutube')}</p>}
        {busy && request.site === 'douyin' && <p>{t('dyUi.verifying')}</p>}
        {request.repeated && <Banner tone="warn">{t('download.verificationRepeated')}</Banner>}
        {error && <Banner tone="error">{error}</Banner>}
      </div>
      <ModalFooter>
        {cancelParsing && <Button variant="ghost" disabled={busy} className="mr-auto" onClick={cancelParsing}>{t('download.verificationCancelParsing')}</Button>}
        <Button variant="ghost" disabled={busy} onClick={closeControl}>{t('download.verificationLater')}</Button>
        <Button variant="primary" disabled={busy} onClick={() => void start()}>
          {busy && <Loader2 size={14} className="animate-spin" />}
          {t('dyUi.verifyButton')}
        </Button>
        {request.site === 'youtube' && <Button disabled={busy} onClick={() => setImporting(true)}>{t('download.verificationContinue')}</Button>}
      </ModalFooter>
    </Modal>
  )
}

export function VerificationPrompt() {
  const request = useStore((s) => s.verification.find((item) => item.open))
  return request ? <VerificationDialog key={request.id} request={request} /> : null
}

export function VerificationBanners({ site, inSelection = false }: { site: Site; inSelection?: boolean }) {
  const t = useT()
  const requests = useStore((s) => s.verification)
  const waiting = requests.filter((request) => request.site === site && !request.open)
  if (!waiting.length) return null
  return (
    <div className={`${inSelection ? 'mx-5 my-2' : 'mx-6 mt-2'} flex shrink-0 flex-col gap-2`}>
      {waiting.map((request) => (
        <Banner key={request.id} icon={ShieldAlert} tone="warn" actions={
          <Button size="sm" variant="primary" onClick={() => void api.verification.reopen(request.id)}>{t('dyUi.verifyButton')}</Button>
        }>
          {request.repeated ? t('download.verificationRepeated') : t('download.verificationRequired', { site: siteName(site, t) })}
        </Banner>
      ))}
    </div>
  )
}
