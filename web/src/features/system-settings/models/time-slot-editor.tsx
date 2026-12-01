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
import { Plus, Trash2 } from 'lucide-react'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

// 与后端 setting/ratio_setting/time_slot.go 的 TimeSlot 结构一一对应
export type TimeSlot = {
  name: string
  enabled: boolean
  time_ranges: string[]
  weekdays: number[]
  multiplier: number
  timezone: string
}

export type TimeSlotConfig = Record<string, TimeSlot[]>

const DEFAULT_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6]
const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function createEmptyTimeSlot(): TimeSlot {
  return {
    name: '',
    enabled: true,
    time_ranges: ['09:00-18:00'],
    multiplier: 1.0,
    weekdays: [...DEFAULT_WEEKDAYS],
    timezone: 'Asia/Shanghai',
  }
}

type TimeSlotEditorProps = {
  timeSlots: TimeSlot[]
  onChange: (slots: TimeSlot[]) => void
}

export function TimeSlotEditor({
  timeSlots,
  onChange,
}: TimeSlotEditorProps) {
  const { t } = useTranslation()

  const addSlot = useCallback(() => {
    onChange([...timeSlots, createEmptyTimeSlot()])
  }, [timeSlots, onChange])

  const removeSlot = useCallback(
    (index: number) => {
      onChange(timeSlots.filter((_, i) => i !== index))
    },
    [timeSlots, onChange]
  )

  const updateSlot = useCallback(
    (index: number, field: keyof TimeSlot, value: unknown) => {
      const updated = timeSlots.map((slot, i) => {
        if (i !== index) return slot
        return { ...slot, [field]: value }
      })
      onChange(updated)
    },
    [timeSlots, onChange]
  )

  const toggleWeekday = useCallback(
    (slotIndex: number, weekday: number) => {
      const slot = timeSlots[slotIndex]
      const weekdays = slot.weekdays.includes(weekday)
        ? slot.weekdays.filter((w) => w !== weekday)
        : [...slot.weekdays, weekday].sort()
      updateSlot(slotIndex, 'weekdays', weekdays)
    },
    [timeSlots, updateSlot]
  )

  return (
    <div className='space-y-4'>
      <div className='flex items-center justify-between'>
        <Label>{t('Time Slots')}</Label>
        <Button type='button' variant='outline' size='sm' onClick={addSlot}>
          {t('Add Time Slot')}
        </Button>
      </div>

      {timeSlots.length === 0 && (
        <p className='text-muted-foreground text-sm'>
          {t('No time slots configured. Add one to enable time-based pricing.')}
        </p>
      )}

      {timeSlots.map((slot, idx) => (
        <div
          key={idx}
          className='border-muted-foreground/20 space-y-3 rounded-lg border p-4'
        >
          <div className='flex items-center justify-between gap-2'>
            <div className='flex items-center gap-2'>
              <input
                type='checkbox'
                checked={slot.enabled}
                onChange={(e) => updateSlot(idx, 'enabled', e.target.checked)}
                className='size-4'
                aria-label={t('Enable this time slot')}
              />
              <Input
                placeholder={t('Slot name')}
                value={slot.name}
                onChange={(e) => updateSlot(idx, 'name', e.target.value)}
                className='h-8 w-40 text-sm'
              />
            </div>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={() => removeSlot(idx)}
              aria-label={t('Delete this time slot')}
            >
              <Trash2 className='text-destructive size-4' />
            </Button>
          </div>

          <div className='grid grid-cols-1 gap-3 sm:grid-cols-3'>
            <div>
              <Label className='text-xs'>{t('Time Ranges')}</Label>
              <div className='mt-1 space-y-1'>
                {slot.time_ranges.map((range, ri) => (
                  <div key={ri} className='flex items-center gap-1'>
                    <Input
                      placeholder='09:00-12:00'
                      value={range}
                      onChange={(e) => {
                        const ranges = [...slot.time_ranges]
                        ranges[ri] = e.target.value
                        updateSlot(idx, 'time_ranges', ranges)
                      }}
                      className='h-7 text-xs'
                    />
                    {slot.time_ranges.length > 1 && (
                      <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        className='size-6 p-0'
                        onClick={() => {
                          const ranges = slot.time_ranges.filter(
                            (_, i) => i !== ri
                          )
                          updateSlot(idx, 'time_ranges', ranges)
                        }}
                      >
                        <Trash2 className='size-3' />
                      </Button>
                    )}
                  </div>
                ))}
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  className='h-6 gap-1 text-xs'
                  onClick={() => {
                    updateSlot(idx, 'time_ranges', [
                      ...slot.time_ranges,
                      '00:00-24:00',
                    ])
                  }}
                >
                  <Plus className='size-3' />
                  {t('Add range')}
                </Button>
              </div>
            </div>

            <div>
              <Label className='text-xs'>{t('Multiplier')}</Label>
              <Input
                type='number'
                step='0.1'
                min='0'
                value={slot.multiplier}
                onChange={(e) =>
                  updateSlot(
                    idx,
                    'multiplier',
                    e.target.value === ''
                      ? 1
                      : Number.parseFloat(e.target.value) || 0
                  )
                }
                className='mt-1 h-7 text-xs'
              />
            </div>

            <div>
              <Label className='text-xs'>{t('Timezone')}</Label>
              <Input
                value={slot.timezone}
                onChange={(e) => updateSlot(idx, 'timezone', e.target.value)}
                className='mt-1 h-7 text-xs'
                placeholder='Asia/Shanghai'
              />
            </div>
          </div>

          <div>
            <Label className='text-xs'>{t('Weekdays')}</Label>
            <div className='mt-1 flex flex-wrap gap-1'>
              {WEEKDAY_LABELS.map((label, wd) => (
                <button
                  key={wd}
                  type='button'
                  onClick={() => toggleWeekday(idx, wd)}
                  className={
                    'rounded px-2 py-0.5 text-[10px] font-medium transition-colors ' +
                    (slot.weekdays.includes(wd)
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground')
                  }
                >
                  {t(label)}
                </button>
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
