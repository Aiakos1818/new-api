import React, { useState } from 'react';
import { API, showError, showSuccess } from '../../../../helpers';
import { displayAmountToQuota } from '../../../../helpers/quota';
import { getCurrencyConfig } from '../../../../helpers';
import { Button, Modal, InputNumber } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';

const SetQuotaModal = ({ visible, onClose, tokens, onSuccess }) => {
  const { t } = useTranslation();
  const [amount, setAmount] = useState(0);
  const [loading, setLoading] = useState(false);

  const handleConfirm = async () => {
    if (amount <= 0) {
      showError(t('请输入额度'));
      return;
    }
    setLoading(true);
    const quotaValue = displayAmountToQuota(amount);
    let successCount = 0;
    for (const token of tokens) {
      try {
        const res = await API.put('/api/token/', {
          id: token.id,
          name: token.name,
          remain_quota: quotaValue,
          expired_time: token.expired_time,
          unlimited_quota: false,
          model_limits_enabled: false,
          model_limits: '',
          allow_ips: token.allow_ips || '',
          group: token.group || '',
          cross_group_retry: !!token.cross_group_retry,
          quota_reset_period: token.quota_reset_period || 'never',
          quota_reset_custom_seconds: token.quota_reset_custom_seconds || 0,
          quota_reset_value: token.quota_reset_value || 0,
        });
        if (res.data.success) {
          successCount++;
        }
      } catch (e) {
        showError(e.message || t('设置额度失败'));
      }
    }
    if (successCount > 0) {
      showSuccess(t('已为 {{count}} 个令牌设置额度', { count: successCount }));
      onSuccess();
      onClose();
    }
    setLoading(false);
  };

  return (
    <Modal
      title={t('批量设置额度')}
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
            disabled={loading || amount <= 0 || tokens.length === 0}
          >
            {t('确认为 {{count}} 个令牌设置额度', { count: tokens.length })}
          </Button>
        </>
      }
    >
      <div className='text-sm text-gray-500 mb-3'>
        {t('已选择 {{count}} 个令牌，将为它们统一设置剩余额度', { count: tokens.length })}
      </div>
      <InputNumber
        value={amount}
        onChange={(val) => setAmount(val || 0)}
        prefix={getCurrencyConfig().symbol}
        placeholder={t('输入额度值')}
        precision={6}
        min={0}
        step={0.000001}
        style={{ width: '100%' }}
        autoFocus
      />
    </Modal>
  );
};

export default SetQuotaModal;
