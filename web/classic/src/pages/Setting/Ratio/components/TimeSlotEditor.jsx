import React from 'react';
import { Button, Input, Tag, Typography } from '@douyinfe/semi-ui';
import { IconDelete, IconPlus } from '@douyinfe/semi-icons';

const { Text } = Typography;
const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const createEmptySlot = () => ({
  name: '',
  enabled: true,
  time_ranges: ['09:00-18:00'],
  multiplier: 1.0,
  weekdays: [0, 1, 2, 3, 4, 5, 6],
  timezone: 'Asia/Shanghai',
});

const TimeSlotEditor = ({ timeSlots = [], onChange, t }) => {
  const addSlot = () => {
    onChange([...timeSlots, createEmptySlot()]);
  };

  const removeSlot = (index) => {
    onChange(timeSlots.filter((_, i) => i !== index));
  };

  const updateSlot = (index, field, value) => {
    const updated = timeSlots.map((slot, i) =>
      i === index ? { ...slot, [field]: value } : slot,
    );
    onChange(updated);
  };

  const updateTimeRange = (slotIndex, rangeIndex, value) => {
    const slot = timeSlots[slotIndex];
    const ranges = [...slot.time_ranges];
    ranges[rangeIndex] = value;
    updateSlot(slotIndex, 'time_ranges', ranges);
  };

  const addTimeRange = (slotIndex) => {
    const slot = timeSlots[slotIndex];
    updateSlot(slotIndex, 'time_ranges', [...slot.time_ranges, '00:00-24:00']);
  };

  const removeTimeRange = (slotIndex, rangeIndex) => {
    const slot = timeSlots[slotIndex];
    const ranges = slot.time_ranges.filter((_, i) => i !== rangeIndex);
    updateSlot(slotIndex, 'time_ranges', ranges);
  };

  const toggleWeekday = (slotIndex, weekday) => {
    const slot = timeSlots[slotIndex];
    const weekdays = slot.weekdays.includes(weekday)
      ? slot.weekdays.filter((w) => w !== weekday)
      : [...slot.weekdays, weekday].sort();
    updateSlot(slotIndex, 'weekdays', weekdays);
  };

  const formatWeekdays = (weekdays) => {
    if (weekdays.length === 7) return t('Every day');
    if (weekdays.length === 5 && !weekdays.includes(0) && !weekdays.includes(6))
      return t('Weekdays');
    if (weekdays.length === 2 && weekdays.includes(0) && weekdays.includes(6))
      return t('Weekends');
    return weekdays.map((w) => WEEKDAY_LABELS[w]).join(', ');
  };

  return (
    <div>
      <div className='mb-3 flex items-center justify-between'>
        <Text strong>{t('Time Slots')}</Text>
        <Button size='small' icon={<IconPlus />} onClick={addSlot}>
          {t('Add Time Slot')}
        </Button>
      </div>
      {timeSlots.length === 0 && (
        <Text type='tertiary'>{t('No time slots configured yet.')}</Text>
      )}
      {timeSlots.map((slot, idx) => (
        <div
          key={idx}
          className='mb-4 rounded-lg border p-4'
          style={{ borderColor: 'var(--semi-color-border)' }}
        >
          <div className='mb-3 flex items-center justify-between'>
            <div className='flex items-center gap-2'>
              <input
                type='checkbox'
                checked={slot.enabled}
                onChange={(e) => updateSlot(idx, 'enabled', e.target.checked)}
              />
              <Input
                placeholder={t('Slot name')}
                value={slot.name}
                onChange={(v) => updateSlot(idx, 'name', v)}
                style={{ width: 180 }}
              />
            </div>
            <Button
              type='danger'
              size='small'
              icon={<IconDelete />}
              onClick={() => removeSlot(idx)}
            />
          </div>
          <div className='mb-3 grid grid-cols-3 gap-4'>
            <div>
              <Text size='small'>{t('Time Ranges')}</Text>
              <div className='mt-1 space-y-1'>
                {slot.time_ranges.map((range, ri) => (
                  <div key={ri} className='flex items-center gap-1'>
                    <Input
                      placeholder='09:00-12:00'
                      value={range}
                      onChange={(v) => updateTimeRange(idx, ri, v)}
                      style={{ width: 140 }}
                    />
                    {slot.time_ranges.length > 1 && (
                      <Button
                        type='danger'
                        size='small'
                        icon={<IconDelete />}
                        onClick={() => removeTimeRange(idx, ri)}
                      />
                    )}
                  </div>
                ))}
                <Button size='small' onClick={() => addTimeRange(idx)}>
                  {t('+ Add range')}
                </Button>
              </div>
            </div>
            <div>
              <Text size='small'>{t('Multiplier')}</Text>
              <Input
                type='number'
                step='0.1'
                min='0'
                value={slot.multiplier}
                onChange={(v) =>
                  updateSlot(idx, 'multiplier', parseFloat(v) || 1)
                }
                style={{ width: 100, marginTop: 4 }}
              />
            </div>
            <div>
              <Text size='small'>{t('Timezone')}</Text>
              <Input
                value={slot.timezone}
                onChange={(v) => updateSlot(idx, 'timezone', v)}
                style={{ width: 160, marginTop: 4 }}
                placeholder='Asia/Shanghai'
              />
            </div>
          </div>
          <div>
            <Text size='small'>{t('Weekdays')}</Text>
            <div className='mt-1 flex flex-wrap gap-1'>
              {WEEKDAY_LABELS.map((label, wd) => (
                <Tag
                  key={wd}
                  type='solid'
                  color={slot.weekdays.includes(wd) ? 'blue' : 'light'}
                  style={{ cursor: 'pointer' }}
                  onClick={() => toggleWeekday(idx, wd)}
                >
                  {t(label)}
                </Tag>
              ))}
            </div>
            <Text size='small' type='tertiary' style={{ marginTop: 4, display: 'block' }}>
              {formatWeekdays(slot.weekdays)}
            </Text>
          </div>
        </div>
      ))}
    </div>
  );
};

TimeSlotEditor.defaultProps = {
  timeSlots: [],
};

export default TimeSlotEditor;
