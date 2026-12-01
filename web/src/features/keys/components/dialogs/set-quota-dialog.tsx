/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { useState } from 'react'
import type { Table } from '@tanstack/react-table'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { getCurrencyDisplay, getCurrencyLabel } from '@/lib/currency'
import { parseQuotaFromDollars } from '@/lib/format'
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
import type { ApiKey } from '../../types'
import { useApiKeys } from '../api-keys-provider'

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

  const amountValue = Number.parseFloat(amount) || 0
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
          auto_groups: apiKey.auto_groups ?? [],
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
        toast.success(
          t('Quota set for {{count}} token(s)', { count: successCount })
        )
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
            {t(
              'Set the remaining quota for {{count}} selected token(s) to a specific value',
              { count: selectedRows.length }
            )}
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
