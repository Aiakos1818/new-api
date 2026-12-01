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

import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Table } from '@tanstack/react-table'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { getUserModels } from '@/lib/api'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { MultiSelect } from '@/components/multi-select'
import { batchSetModelLimits } from '../../api'
import type { ApiKey } from '../../types'
import { useApiKeys } from '../api-keys-provider'

type BatchSetModelLimitsMode = 'limit' | 'clear'

interface BatchSetModelLimitsDialogProps<TData> {
  open: boolean
  onOpenChange: (open: boolean) => void
  table: Table<TData>
}

export function BatchSetModelLimitsDialog<TData>({
  open,
  onOpenChange,
  table,
}: BatchSetModelLimitsDialogProps<TData>) {
  const { t } = useTranslation()
  const { triggerRefresh } = useApiKeys()
  const [mode, setMode] = useState<BatchSetModelLimitsMode>('limit')
  const [selectedModels, setSelectedModels] = useState<string[]>([])
  const [loading, setLoading] = useState(false)

  const { data: modelsData } = useQuery({
    queryKey: ['user-models'],
    queryFn: getUserModels,
    enabled: open,
    staleTime: 5 * 60 * 1000,
  })

  const modelOptions = useMemo(() => {
    const items = modelsData?.data ?? []
    return items.map((model) => ({ label: model, value: model }))
  }, [modelsData?.data])

  useEffect(() => {
    if (open) {
      setMode('limit')
      setSelectedModels([])
    }
  }, [open])

  const selectedRows = table.getFilteredSelectedRowModel().rows
  const selectedIds = selectedRows.reduce<number[]>((ids, row) => {
    const id = (row.original as ApiKey).id
    if (typeof id === 'number') {
      ids.push(id)
    }
    return ids
  }, [])

  const isClear = mode === 'clear'
  const canConfirm =
    selectedIds.length > 0 && (isClear || selectedModels.length > 0)

  const handleConfirm = async () => {
    if (!canConfirm) return
    setLoading(true)
    try {
      const model_limits = isClear ? '' : selectedModels.join(',')
      const model_limits_enabled = !isClear && selectedModels.length > 0
      const result = await batchSetModelLimits(
        selectedIds,
        model_limits_enabled,
        model_limits
      )
      const successCount =
        result.success && typeof result.data === 'number' ? result.data : 0
      if (successCount > 0) {
        toast.success(
          isClear
            ? t('Model limits cleared for {{count}} token(s)', {
                count: successCount,
              })
            : t('Model limits set for {{count}} token(s)', {
                count: successCount,
              })
        )
        table.resetRowSelection()
        triggerRefresh()
        onOpenChange(false)
      } else {
        toast.error(t('Failed to set model limits'))
      }
    } catch {
      toast.error(t('Failed to set model limits'))
    } finally {
      setLoading(false)
    }
  }

  const handleCancel = () => {
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Set Available Models')}</DialogTitle>
          <DialogDescription>
            {t(
              'Apply the same model limits to {{count}} selected token(s). Tokens not selected are not affected.',
              { count: selectedIds.length }
            )}
          </DialogDescription>
        </DialogHeader>
        <div className='space-y-4'>
          <div className='space-y-2'>
            <Label>{t('Operation')}</Label>
            <RadioGroup
              value={mode}
              onValueChange={(value) =>
                setMode(value as BatchSetModelLimitsMode)
              }
              className='flex gap-4'
            >
              <div className='flex items-center gap-2'>
                <RadioGroupItem value='limit' id='mode-limit' />
                <Label htmlFor='mode-limit' className='cursor-pointer'>
                  {t('Restrict to selected models')}
                </Label>
              </div>
              <div className='flex items-center gap-2'>
                <RadioGroupItem value='clear' id='mode-clear' />
                <Label htmlFor='mode-clear' className='cursor-pointer'>
                  {t('Clear model limits (allow all)')}
                </Label>
              </div>
            </RadioGroup>
          </div>

          {!isClear && (
            <div className='space-y-2'>
              <Label>{t('Models')}</Label>
              <MultiSelect
                options={modelOptions}
                selected={selectedModels}
                onChange={setSelectedModels}
                placeholder={t('Select models (empty for allow all)')}
              />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant='outline' onClick={handleCancel}>
            {t('Cancel')}
          </Button>
          <Button onClick={handleConfirm} disabled={loading || !canConfirm}>
            {loading ? t('Processing...') : t('Confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
