import { useState } from 'react'
import { type Table } from '@tanstack/react-table'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { getCurrencyDisplay, getCurrencyLabel } from '@/lib/currency'
import { formatQuota, parseQuotaFromDollars } from '@/lib/format'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { updateApiKey } from '../../api'
import { useApiKeys } from '../api-keys-provider'
import { type ApiKey } from '../../types'

interface BatchSetQuotaDialogProps<TData> {
  open: boolean
  onOpenChange: (open: boolean) => void
  table: Table<TData>
}

export function BatchSetQuotaDialog<TData>({
  open,
  onOpenChange,
  table,
}: BatchSetQuotaDialogProps<TData>) {
  const { t } = useTranslation()
  const { triggerRefresh } = useApiKeys()
  const [amount, setAmount] = useState('')
  const [loading, setLoading] = useState(false)

  const selectedRows = table.getFilteredSelectedRowModel().rows
  const { meta: currencyMeta } = getCurrencyDisplay()
  const currencyLabel = getCurrencyLabel()
  const tokensOnly = currencyMeta.kind === 'tokens'

  const amountValue = parseFloat(amount) || 0
  const quotaValue = parseQuotaFromDollars(Math.abs(amountValue))

  const handleConfirm = async () => {
    if (!amount) return
    setLoading(true)
    let successCount = 0
    try {
      for (const row of selectedRows) {
        const apiKey = row.original as ApiKey
        const result = await updateApiKey({
          id: apiKey.id,
          name: apiKey.name,
          remain_quota: quotaValue,
          expired_time: apiKey.expired_time,
          unlimited_quota: false,
          model_limits_enabled: apiKey.model_limits_enabled,
          model_limits: apiKey.model_limits || '',
          allow_ips: apiKey.allow_ips || '',
          group: apiKey.group || '',
          cross_group_retry: !!apiKey.cross_group_retry,
          quota_reset_period: apiKey.quota_reset_period || 'never',
          quota_reset_custom_seconds: apiKey.quota_reset_custom_seconds || 0,
          quota_reset_value: apiKey.quota_reset_value || 0,
        })
        if (result.success) {
          successCount++
        }
      }
      if (successCount > 0) {
        toast.success(t('Quota set for {{count}} token(s)', { count: successCount }))
        table.resetRowSelection()
        triggerRefresh()
        setAmount('')
        onOpenChange(false)
      } else {
        toast.error(t('Failed to set quota'))
      }
    } catch {
      toast.error(t('Failed to set quota'))
    } finally {
      setLoading(false)
    }
  }

  const handleCancel = () => {
    setAmount('')
    onOpenChange(false)
  }

  const placeholder = tokensOnly
    ? t('Enter amount in tokens')
    : t('Enter amount in {{currency}}', { currency: currencyLabel })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Set Quota')}</DialogTitle>
          <DialogDescription>
            {t('Set the remaining quota for {{count}} selected token(s) to a specific value', { count: selectedRows.length })}
          </DialogDescription>
        </DialogHeader>
        <div className='space-y-4'>
          <div className='space-y-2'>
            <Label>
              {t('Quota')} ({currencyLabel})
            </Label>
            <Input
              type='number'
              step={tokensOnly ? 1 : 0.000001}
              min={0}
              placeholder={placeholder}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirm()
              }}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant='outline' onClick={handleCancel}>
            {t('Cancel')}
          </Button>
          <Button onClick={handleConfirm} disabled={loading || !amount}>
            {loading ? t('Processing...') : t('Confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
