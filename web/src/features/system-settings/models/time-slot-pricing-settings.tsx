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
import { Code2, Eye, Plus, Trash2 } from 'lucide-react'
import { memo, useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { JsonCodeEditor } from '@/components/json-code-editor'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useModelPricing } from '@/features/model-pricing/api'
import { handleServerError } from '@/lib/handle-server-error'

import { useUpdateOption } from '../hooks/use-update-option'
import { TimeSlotEditor } from './time-slot-editor'
import type { TimeSlot, TimeSlotConfig } from './time-slot-utils'

const OPTION_KEY = 'time_slot_pricing'

type ModelRow = {
  model: string
  slots: TimeSlot[]
}

function toRows(config: TimeSlotConfig): ModelRow[] {
  return Object.keys(config)
    .sort()
    .map((model) => ({
      model,
      slots: Array.isArray(config[model]) ? config[model] : [],
    }))
}

function parseConfig(raw: string | undefined): {
  rows: ModelRow[]
  error: string | null
} {
  const text = (raw ?? '').toString().trim()
  if (!text || text === '{}') return { rows: [], error: null }
  try {
    const parsed = JSON.parse(text) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { rows: [], error: 'Invalid JSON format' }
    }
    const config: TimeSlotConfig = {}
    for (const [model, slots] of Object.entries(
      parsed as Record<string, unknown>
    )) {
      config[model] = Array.isArray(slots) ? (slots as TimeSlot[]) : []
    }
    return { rows: toRows(config), error: null }
  } catch {
    return { rows: [], error: 'Invalid JSON format' }
  }
}

function toConfig(rows: ModelRow[]): TimeSlotConfig {
  const config: TimeSlotConfig = {}
  for (const row of rows) {
    const model = row.model.trim()
    if (!model) continue
    config[model] = row.slots
  }
  return config
}

export const TimeSlotPricingSettings = memo(function TimeSlotPricingSettings({
  defaultValue,
}: {
  defaultValue: string
}) {
  const { t } = useTranslation()
  const updateOption = useUpdateOption()

  const initial = useMemo(() => {
    const parsed = parseConfig(defaultValue)
    return parsed.rows
  }, [defaultValue])

  const [rows, setRows] = useState<ModelRow[]>(initial)
  const [newModel, setNewModel] = useState('')
  const [editMode, setEditMode] = useState<'visual' | 'json'>('visual')
  const [jsonText, setJsonText] = useState(() =>
    JSON.stringify(toConfig(initial), null, 2)
  )
  const [jsonError, setJsonError] = useState<string | null>(null)

  const pricingQuery = useModelPricing()
  const modelNames = useMemo(() => {
    const entries = pricingQuery.data?.entries ?? []
    return entries
      .map((entry) => entry.model_name)
      .filter((name) => Boolean(name))
      .sort()
  }, [pricingQuery.data])

  const addModel = useCallback(() => {
    const name = newModel.trim()
    if (!name) return
    if (rows.some((row) => row.model === name)) {
      toast.error(t('This model already has time slot pricing'))
      return
    }
    setRows((prev) =>
      [...prev, { model: name, slots: [] }].sort((a, b) =>
        a.model.localeCompare(b.model)
      )
    )
    setNewModel('')
  }, [newModel, rows, t])

  const removeModel = useCallback((model: string) => {
    setRows((prev) => prev.filter((row) => row.model !== model))
  }, [])

  const updateSlots = useCallback((model: string, slots: TimeSlot[]) => {
    setRows((prev) =>
      prev.map((row) => (row.model === model ? { ...row, slots } : row))
    )
  }, [])

  const toggleEditMode = useCallback(() => {
    setEditMode((prev) => {
      if (prev === 'visual') {
        setJsonText(JSON.stringify(toConfig(rows), null, 2))
        setJsonError(null)
        return 'json'
      }
      const parsed = parseConfig(jsonText)
      if (parsed.error) {
        setJsonError(t('Please fix JSON errors before saving'))
        return 'json'
      }
      setJsonError(null)
      setRows(parsed.rows)
      return 'visual'
    })
  }, [jsonText, rows, t])

  const handleJsonChange = useCallback((value: string) => {
    setJsonText(value)
    const parsed = parseConfig(value)
    setJsonError(parsed.error ? t('Invalid JSON format') : null)
  }, [t])

  const handleSave = useCallback(async () => {
    let config: TimeSlotConfig
    if (editMode === 'json') {
      const parsed = parseConfig(jsonText)
      if (parsed.error) {
        toast.error(t('Please fix JSON errors before saving'))
        return
      }
      config = toConfig(parsed.rows)
    } else {
      config = toConfig(rows)
    }
    try {
      await updateOption.mutateAsync({
        key: OPTION_KEY,
        value: JSON.stringify(config, null, 2),
      })
      setRows(toRows(config))
      setJsonText(JSON.stringify(config, null, 2))
      toast.success(t('Time slot pricing saved'))
    } catch (error) {
      handleServerError(error)
    }
  }, [editMode, jsonText, rows, t, updateOption])

  return (
    <div className='space-y-4'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div>
          <Label className='text-sm font-medium'>
            {t('Time Slot Pricing')}
          </Label>
          <p className='text-muted-foreground text-xs'>
            {t(
              'Apply a quota multiplier to a model during the configured time ranges and weekdays'
            )}
          </p>
        </div>
        <div className='flex items-center gap-2'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={toggleEditMode}
          >
            {editMode === 'visual' ? (
              <>
                <Code2 className='size-4' />
                {t('Edit as JSON')}
              </>
            ) : (
              <>
                <Eye className='size-4' />
                {t('Visual editor')}
              </>
            )}
          </Button>
          <Button
            type='button'
            size='sm'
            onClick={handleSave}
            disabled={
              updateOption.isPending ||
              (editMode === 'json' && Boolean(jsonError))
            }
          >
            {t('Save time slot pricing')}
          </Button>
        </div>
      </div>

      {editMode === 'json' ? (
        <div className='space-y-2'>
          <JsonCodeEditor
            value={jsonText}
            onChange={handleJsonChange}
            heightClassName='h-96 min-h-96 max-h-96'
            aria-invalid={Boolean(jsonError)}
          />
          {jsonError && (
            <p className='text-destructive text-sm'>{t(jsonError)}</p>
          )}
        </div>
      ) : (
        <>
          <div className='flex flex-wrap items-end gap-2'>
            <div className='min-w-56 flex-1 space-y-1'>
              <Label className='text-xs'>{t('Model')}</Label>
              <Input
                list='time-slot-model-options'
                value={newModel}
                onChange={(e) => setNewModel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addModel()
                  }
                }}
                placeholder={t('Select or type a model name')}
              />
              <datalist id='time-slot-model-options'>
                {modelNames.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>
            <Button type='button' variant='outline' size='sm' onClick={addModel}>
              <Plus className='size-4' />
              {t('Add model')}
            </Button>
          </div>

          {rows.length === 0 && (
            <p className='text-muted-foreground text-sm'>
              {t(
                'No model is configured with time slot pricing yet. Add a model to enable it.'
              )}
            </p>
          )}

          <div className='space-y-4'>
            {rows.map((row) => (
              <div
                key={row.model}
                className='space-y-3 rounded-lg border p-4'
              >
                <div className='flex items-center justify-between gap-2'>
                  <div className='text-sm font-semibold'>{row.model}</div>
                  <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    onClick={() => removeModel(row.model)}
                    aria-label={t('Remove this model')}
                  >
                    <Trash2 className='text-destructive size-4' />
                  </Button>
                </div>
                <TimeSlotEditor
                  timeSlots={row.slots}
                  onChange={(slots) => updateSlots(row.model, slots)}
                />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
})
