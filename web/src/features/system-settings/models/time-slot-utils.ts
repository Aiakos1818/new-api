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

// 时段倍率数据结构与默认值（与后端 setting/ratio_setting/time_slot.go 对应）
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

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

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
