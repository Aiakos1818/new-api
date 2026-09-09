/*
Copyright (C) 2025 QuantumNous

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

import React, { useEffect, useState } from 'react';
import { API, showError, showSuccess, selectFilter } from '../../../../helpers';
import { Button, Modal, Radio, RadioGroup, Select } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';

const SetModelsModal = ({ visible, onClose, tokens, onSuccess }) => {
  const { t } = useTranslation();
  const [mode, setMode] = useState('limit'); // 'limit' | 'clear'
  const [selectedModels, setSelectedModels] = useState([]);
  const [modelOptions, setModelOptions] = useState([]);
  const [loading, setLoading] = useState(false);

  const loadModels = async () => {
    try {
      const res = await API.get('/api/user/models');
      const { success, message, data } = res.data;
      if (success) {
        const options = (data || []).map((model) => ({
          label: model,
          value: model,
        }));
        setModelOptions(options);
      } else {
        showError(message ? t(message) : t('获取模型列表失败'));
      }
    } catch (e) {
      showError(e.message || t('获取模型列表失败'));
    }
  };

  useEffect(() => {
    if (visible) {
      setMode('limit');
      setSelectedModels([]);
      loadModels();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const isClear = mode === 'clear';
  const canConfirm =
    tokens.length > 0 && (isClear || selectedModels.length > 0);

  const handleConfirm = async () => {
    if (!canConfirm) return;
    setLoading(true);
    const model_limits = isClear ? '' : selectedModels.join(',');
    const model_limits_enabled = !isClear && selectedModels.length > 0;
    const ids = tokens.map((token) => token.id);
    try {
      const res = await API.post('/api/token/batch/model-limits', {
        ids,
        model_limits_enabled,
        model_limits,
      });
      const { success, message, data } = res.data;
      if (success) {
        const count = typeof data === 'number' ? data : 0;
        if (count > 0) {
          if (isClear) {
            showSuccess(t('已清除 {{count}} 个令牌的模型限制', { count }));
          } else {
            showSuccess(t('已为 {{count}} 个令牌设置可用模型', { count }));
          }
          onSuccess();
          onClose();
        } else {
          showError(t('没有令牌被更新，请检查选择'));
        }
      } else {
        showError(message ? t(message) : t('设置可用模型失败'));
      }
    } catch (e) {
      showError(e.message || t('设置可用模型失败'));
    } finally {
      setLoading(false);
    }
  };

  const confirmText = isClear
    ? t('清除 {{count}} 个令牌的模型限制', { count: tokens.length })
    : t('为 {{count}} 个令牌设置可用模型', { count: tokens.length });

  return (
    <Modal
      title={t('批量设置可用模型')}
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
            disabled={loading || !canConfirm}
          >
            {confirmText}
          </Button>
        </>
      }
    >
      <div className='text-sm text-gray-500 mb-3'>
        {t(
          '已选择 {{count}} 个令牌，将统一设置其可用模型，未选择的令牌不受影响',
          {
            count: tokens.length,
          },
        )}
      </div>

      <RadioGroup
        type='button'
        value={mode}
        onChange={(e) => {
          setMode(e.target.value);
          if (e.target.value === 'clear') {
            setSelectedModels([]);
          }
        }}
        style={{ marginBottom: 16 }}
      >
        <Radio value='limit'>{t('限制为所选模型')}</Radio>
        <Radio value='clear'>{t('清除限制（允许所有模型）')}</Radio>
      </RadioGroup>

      {!isClear && (
        <Select
          multiple
          value={selectedModels}
          onChange={(value) => setSelectedModels(value || [])}
          optionList={modelOptions}
          placeholder={t('请选择该令牌支持的模型')}
          filter={selectFilter}
          autoClearSearchValue={false}
          searchPosition='dropdown'
          showClear
          style={{ width: '100%' }}
        />
      )}
    </Modal>
  );
};

export default SetModelsModal;
