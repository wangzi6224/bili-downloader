import { useState } from 'react'
import { FileVideo, Loader2 } from 'lucide-react'
import { useT } from '../i18n'
import { api } from '../store'
import { Button } from './ui'

export function ConvertButton({ source }: { source: { taskId: string } | { key: string } }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const convert = async () => {
    setBusy(true)
    try {
      await api.history.convert(source)
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const icon = busy ? Loader2 : FileVideo
  const label = t('selection.convert')
  return (
    <Button size="sm" icon={icon} title={label} aria-label={label} disabled={busy} onClick={convert}
      className={'taskId' in source ? 'queue-convert' : undefined}>
      <span className="truncate">{label}</span>
    </Button>
  )
}
