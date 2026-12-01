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
import { useTranslation } from 'react-i18next'

import { StatusBadge } from '@/components/status-badge'
import { cn } from '@/lib/utils'

import type { PricingModel } from '../types'

type TimeSlotInfo = {
  name: string
  multiplier: number
}

export function getTimeSlotInfo(model: PricingModel): TimeSlotInfo | null {
  const multiplier = model.time_slot_multiplier
  if (!model.active_time_slot || multiplier == null || multiplier === 1) {
    return null
  }
  return { name: model.active_time_slot, multiplier }
}

interface ModelTimeSlotBadgeProps {
  model: PricingModel
  showName?: boolean
  className?: string
}

export function ModelTimeSlotBadge(props: ModelTimeSlotBadgeProps) {
  const { t } = useTranslation()
  const info = getTimeSlotInfo(props.model)
  if (!info) return null

  const label = props.showName
    ? `${t('Time Slot')} ${info.name} ${info.multiplier}x`
    : `${t('Time Slot')} ${info.multiplier}x`

  return (
    <StatusBadge
      label={label}
      variant='warning'
      copyable={false}
      size='sm'
      className={cn(props.className)}
    />
  )
}
