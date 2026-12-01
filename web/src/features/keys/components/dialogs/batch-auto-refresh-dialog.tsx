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
import { type Table } from '@tanstack/react-table'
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
import { type ApiKey } from '../../types'
import { useApiKeys } from '../api-keys-provider'

interface BatchAutoRefreshDialogProps<TData> {
  open: boolean
  onOpenChange: (open: boolean) => void
  table: Table<TData>
}

const NATIVE_SELECT_CLASS =
  'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'

export function BatchAutoRefreshDialog<TData>({
  open,
  onOpenChange,
  table,
}: BatchAutoRefreshDialogProps<TData>) {
  const { t } = useTranslation()
  const { triggerRefresh } = useApiKeys()
  const [period, setPeriod] = useState<string>('never')
  const [customSeconds, setCustomSeconds] = useState<number>(0)
  const [resetValueDollars, setResetValueDollars] = useState<string>('')
  const [loading, setLoading] = useState(false)

  const selectedRows = table.getFilteredSelectedRowModel().rows
  const { meta: currencyMeta } = getCurrencyDisplay()
  const currencyLabel = getCurrencyLabel()
  const tokensOnly = currencyMeta.kind === 'tokens'

  const handleConfirm = async () => {
    setLoading(true)
    let successCount = 0
    try {
      for (const row of selectedRows) {
        const apiKey = row.original as ApiKey
        const result = await updateApiKey({
          id: apiKey.id,
          name: apiKey.name,
          remain_quota: apiKey.remain_quota,
          expired_time: apiKey.expired_time,
          unlimited_quota: apiKey.unlimited_quota,
          model_limits_enabled: apiKey.model_limits_enabled,
          model_limits: apiKey.model_limits || '',
          allow_ips: apiKey.allow_ips || '',
          group: apiKey.group || '',
          auto_groups: apiKey.auto_groups ?? [],
          cross_group_retry: !!apiKey.cross_group_retry,
          quota_reset_period: period,
          quota_reset_custom_seconds: period === 'custom' ? customSeconds : 0,
          quota_reset_value: resetValueDollars
            ? parseQuotaFromDollars(Number.parseFloat(resetValueDollars) || 0)
            : apiKey.quota_reset_value,
        })
        if (result.success) {
          successCount++
        }
      }
      if (successCount > 0) {
        toast.success(
          t('Auto refresh configured for {{count}} token(s)', {
            count: successCount,
          })
        )
        table.resetRowSelection()
        triggerRefresh()
        onOpenChange(false)
      } else {
        toast.error(t('Failed to configure auto refresh'))
      }
    } catch {
      toast.error(t('Failed to configure auto refresh'))
    } finally {
      setLoading(false)
    }
  }

  const handleCancel = () => {
    setPeriod('never')
    setCustomSeconds(0)
    setResetValueDollars('')
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Batch Auto Refresh')}</DialogTitle>
          <DialogDescription>
            {t(
              'Configure automatic quota refresh for {{count}} selected token(s)',
              { count: selectedRows.length }
            )}
          </DialogDescription>
        </DialogHeader>
        <div className='space-y-4'>
          <div className='space-y-2'>
            <Label>{t('Reset Period')}</Label>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className={NATIVE_SELECT_CLASS}
            >
              <option value='never'>{t('Never')}</option>
              <option value='daily'>{t('Daily')}</option>
              <option value='weekly'>{t('Weekly')}</option>
              <option value='monthly'>{t('Monthly')}</option>
              <option value='custom'>{t('Custom')}</option>
            </select>
          </div>

          {period === 'custom' && (
            <div className='space-y-2'>
              <Label>{t('Custom Interval (seconds)')}</Label>
              <Input
                type='number'
                min={60}
                value={customSeconds}
                onChange={(e) =>
                  setCustomSeconds(Number.parseInt(e.target.value, 10) || 0)
                }
                placeholder={t('Enter custom interval in seconds')}
              />
            </div>
          )}

          <div className='space-y-2'>
            <Label>
              {t('Reset Quota Value')} ({currencyLabel})
            </Label>
            <Input
              type='number'
              step={tokensOnly ? 1 : 0.000001}
              min={0}
              value={resetValueDollars}
              onChange={(e) => setResetValueDollars(e.target.value)}
              placeholder={t('Leave empty to keep current total')}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant='outline' onClick={handleCancel}>
            {t('Cancel')}
          </Button>
          <Button onClick={handleConfirm} disabled={loading}>
            {loading ? t('Processing...') : t('Confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
