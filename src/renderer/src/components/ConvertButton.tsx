import { useState } from 'react'
import { ArrowRightLeft, Loader2 } from 'lucide-react'
import { useT } from '../i18n'
import { api } from '../store'
import { Button, IconButton } from './ui'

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
  const icon = busy ? Loader2 : ArrowRightLeft
  const label = t('selection.convert')
  return 'taskId' in source
    ? <IconButton icon={icon} label={label} disabled={busy} onClick={convert} />
    : <Button size="sm" icon={icon} disabled={busy} onClick={convert}>{label}</Button>
}
