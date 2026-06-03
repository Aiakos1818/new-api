import React, { useState } from 'react';
import { API, showError, showSuccess, getCurrencyConfig } from '../../../../helpers';
import { displayAmountToQuota } from '../../../../helpers/quota';
import { Button, Modal, InputNumber, Select } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';

const resetPeriodOptions = [
  { value: 'never', label: '不重置' },
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周' },
  { value: 'monthly', label: '每月' },
  { value: 'custom', label: '自定义(秒)' },
];

const BatchAutoRefreshModal = ({ visible, onClose, tokens, onSuccess }) => {
  const { t } = useTranslation();
  const [period, setPeriod] = useState('never');
  const [customSeconds, setCustomSeconds] = useState(0);
  const [resetValueAmount, setResetValueAmount] = useState(0);
  const [loading, setLoading] = useState(false);

  const handleConfirm = async () => {
    setLoading(true);
    let successCount = 0;
    for (const token of tokens) {
      const resetValue = resetValueAmount > 0
        ? displayAmountToQuota(resetValueAmount)
        : (token.quota_reset_value || 0);
      try {
        const res = await API.put('/api/token/', {
          id: token.id,
          name: token.name,
          remain_quota: token.remain_quota,
          expired_time: token.expired_time,
          unlimited_quota: token.unlimited_quota,
          model_limits_enabled: false,
          model_limits: '',
          allow_ips: token.allow_ips || '',
          group: token.group || '',
          cross_group_retry: !!token.cross_group_retry,
          quota_reset_period: period,
          quota_reset_custom_seconds: period === 'custom' ? customSeconds : 0,
          quota_reset_value: resetValue,
        });
        if (res.data.success) {
          successCount++;
        }
      } catch (e) {
        showError(e.message || t('设置自动刷新失败'));
      }
    }
    if (successCount > 0) {
      showSuccess(t('已为 {{count}} 个令牌设置自动刷新', { count: successCount }));
      onSuccess();
      onClose();
    }
    setLoading(false);
  };

  return (
    <Modal
      title={t('批量自动刷新额度')}
      visible={visible}
      onCancel={onClose}
      footer={
        <>
          <Button type='tertiary' onClick={onClose}>
            {t('取消')}
          </Button>
          <Button
            theme='solid'
            onClick={handleConfirm}
            loading={loading}
            disabled={loading || tokens.length === 0}
          >
            {t('确认为 {{count}} 个令牌设置', { count: tokens.length })}
          </Button>
        </>
      }
    >
      <div className='text-sm text-gray-500 mb-4'>
        {t('已选择 {{count}} 个令牌，将为它们统一设置自动刷新额度', { count: tokens.length })}
      </div>

      <div className='mb-4'>
        <label className='text-sm font-medium mb-1 block'>{t('重置周期')}</label>
        <Select
          value={period}
          onChange={setPeriod}
          style={{ width: '100%' }}
        >
          {resetPeriodOptions.map((o) => (
            <Select.Option key={o.value} value={o.value}>
              {o.label}
            </Select.Option>
          ))}
        </Select>
      </div>

      {period === 'custom' && (
        <div className='mb-4'>
          <label className='text-sm font-medium mb-1 block'>{t('自定义秒数')}</label>
          <InputNumber
            value={customSeconds}
            onChange={(val) => setCustomSeconds(val || 0)}
            min={60}
            precision={0}
            placeholder={t('输入秒数')}
            style={{ width: '100%' }}
          />
        </div>
      )}

      <div className='mb-4'>
        <label className='text-sm font-medium mb-1 block'>{t('刷新额度')} ({getCurrencyConfig().symbol})</label>
        <InputNumber
          value={resetValueAmount}
          onChange={(val) => setResetValueAmount(val || 0)}
          prefix={getCurrencyConfig().symbol}
          placeholder={t('留空则恢复为当前总额度')}
          precision={6}
          min={0}
          step={0.000001}
          style={{ width: '100%' }}
        />
      </div>
    </Modal>
  );
};

export default BatchAutoRefreshModal;
