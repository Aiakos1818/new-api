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

import React, { useState } from 'react';
import { Button, Space } from '@douyinfe/semi-ui';
import { showError } from '../../../helpers';
import CopyTokensModal from './modals/CopyTokensModal';
import DeleteTokensModal from './modals/DeleteTokensModal';
import SetQuotaModal from './modals/SetQuotaModal';
import BatchAutoRefreshModal from './modals/BatchAutoRefreshModal';
import SetModelsModal from './modals/SetModelsModal';

const TokensActions = ({
  selectedKeys,
  setEditingToken,
  setShowEdit,
  batchCopyTokens,
  batchDeleteTokens,
  refresh,
  t,
}) => {
  // Modal states
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  // Handle copy selected tokens with options
  const handleCopySelectedTokens = () => {
    if (selectedKeys.length === 0) {
      showError(t('请至少选择一个令牌！'));
      return;
    }
    setShowCopyModal(true);
  };

  const [showSetQuotaModal, setShowSetQuotaModal] = useState(false);
  const [showAutoRefreshModal, setShowAutoRefreshModal] = useState(false);
  const [showSetModelsModal, setShowSetModelsModal] = useState(false);

  // Handle delete selected tokens with confirmation
  const handleDeleteSelectedTokens = () => {
    if (selectedKeys.length === 0) {
      showError(t('请至少选择一个令牌！'));
      return;
    }
    setShowDeleteModal(true);
  };

  // Handle set quota for selected tokens
  const handleSetQuota = () => {
    if (selectedKeys.length === 0) {
      showError(t('请至少选择一个令牌！'));
      return;
    }
    setShowSetQuotaModal(true);
  };

  // Handle auto refresh for selected tokens
  const handleAutoRefresh = () => {
    if (selectedKeys.length === 0) {
      showError(t('请至少选择一个令牌！'));
      return;
    }
    setShowAutoRefreshModal(true);
  };

  // Handle set available models for selected tokens
  const handleSetModels = () => {
    if (selectedKeys.length === 0) {
      showError(t('请至少选择一个令牌！'));
      return;
    }
    setShowSetModelsModal(true);
  };

  // Handle delete confirmation
  const handleConfirmDelete = () => {
    batchDeleteTokens();
    setShowDeleteModal(false);
  };

  const setQuotaTokens = selectedKeys || [];

  return (
    <>
      <div className='flex flex-wrap gap-2 w-full md:w-auto order-2 md:order-1'>
        <Button
          type='primary'
          className='flex-1 md:flex-initial'
          onClick={() => {
            setEditingToken({
              id: undefined,
            });
            setShowEdit(true);
          }}
          size='small'
        >
          {t('添加令牌')}
        </Button>

        <Button
          type='tertiary'
          className='flex-1 md:flex-initial'
          onClick={handleCopySelectedTokens}
          size='small'
        >
          {t('复制所选令牌')}
        </Button>

        <Button
          type='danger'
          className='w-full md:w-auto'
          onClick={handleDeleteSelectedTokens}
          size='small'
        >
          {t('删除所选令牌')}
        </Button>

        <Button
          type='secondary'
          className='flex-1 md:flex-initial'
          onClick={handleSetQuota}
          size='small'
        >
          {t('设置所选令牌额度')}
        </Button>

        <Button
          type='secondary'
          className='flex-1 md:flex-initial'
          onClick={handleAutoRefresh}
          size='small'
        >
          {t('设置自动刷新额度')}
        </Button>

        <Button
          type='secondary'
          className='flex-1 md:flex-initial'
          onClick={handleSetModels}
          size='small'
        >
          {t('设置所选令牌可用模型')}
        </Button>
      </div>

      <CopyTokensModal
        visible={showCopyModal}
        onCancel={() => setShowCopyModal(false)}
        batchCopyTokens={batchCopyTokens}
        t={t}
      />

      <DeleteTokensModal
        visible={showDeleteModal}
        onCancel={() => setShowDeleteModal(false)}
        onConfirm={handleConfirmDelete}
        selectedKeys={selectedKeys}
        t={t}
      />

      <BatchAutoRefreshModal
        visible={showAutoRefreshModal}
        onClose={() => setShowAutoRefreshModal(false)}
        tokens={setQuotaTokens}
        onSuccess={() => refresh(undefined, true)}
      />

      <SetQuotaModal
        visible={showSetQuotaModal}
        onClose={() => setShowSetQuotaModal(false)}
        tokens={setQuotaTokens}
        onSuccess={() => refresh(undefined, true)}
      />

      <SetModelsModal
        visible={showSetModelsModal}
        onClose={() => setShowSetModelsModal(false)}
        tokens={setQuotaTokens}
        onSuccess={() => refresh(undefined, true)}
      />
    </>
  );
};

export default TokensActions;
