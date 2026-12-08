<template>
  <el-dialog
    :model-value="visible"
    :title="item ? '编辑导航' : '新增导航'"
    width="560px"
    @update:model-value="$emit('update:visible', $event)"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="100px">
      <el-form-item label="名称" prop="name">
        <el-input v-model="form.name" placeholder="站点名称" />
      </el-form-item>
      <el-form-item label="昵称">
        <el-input v-model="form.nickname" placeholder="可选" />
      </el-form-item>
      <el-form-item label="域名" prop="domains">
        <el-input
          v-model="form.domainsText"
          type="textarea"
          :rows="2"
          placeholder="每行一个域名，第一个将用于跳转和获取图标"
        />
      </el-form-item>
      <el-form-item label="Trackers" prop="trackersText">
        <el-input
          v-model="form.trackersText"
          type="textarea"
          :rows="3"
          placeholder="每行一个 tracker 地址，可选（用于筛选）"
        />
      </el-form-item>
      <el-form-item label="开站日期">
        <el-date-picker
          v-model="form.openDate"
          type="date"
          value-format="YYYY-MM-DD"
          placeholder="选择开站日期"
          style="width: 100%"
        />
      </el-form-item>
      <el-form-item label="关站日期">
        <el-date-picker
          v-model="form.closeDate"
          type="date"
          value-format="YYYY-MM-DD"
          placeholder="选择关站日期"
          style="width: 100%"
        />
      </el-form-item>
      <el-form-item label="站点在线">
        <el-switch v-model="form.online" />
      </el-form-item>
      <el-form-item label="拥有">
        <el-switch v-model="form.owned" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button
        v-if="item"
        type="danger"
        style="float: left;"
        :loading="deleting"
        @click="handleDelete"
      >
        删除
      </el-button>
      <el-button @click="$emit('update:visible', false)">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submitForm">确定</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { createNavigation, updateNavigation, deleteNavigation } from '../../api/navigation';

const props = defineProps({
  visible: Boolean,
  item: Object, // 为 null 表示新增，否则为编辑
});

const emit = defineEmits(['update:visible', 'saved', 'deleted']);

const formRef = ref();
const submitting = ref(false);
const deleting = ref(false);

const form = ref({
  name: '',
  nickname: '',
  domainsText: '',
  trackersText: '',
  openDate: '',
  closeDate: '',
  online: false,
  owned: false,
});

// 域名 / Tracker 都要用 new URL() 解析并做协议白名单：旧 validator 只校验非空，
// javascript: / data: 等协议会被存进配置，点击卡片时被 window.open 直接打开。
// Tracker 除 http/https 外还常用 udp，与后端 validateTrackerUrl 保持一致。
const DOMAIN_SCHEMES = new Set(['http:', 'https:']);
const TRACKER_SCHEMES = new Set(['http:', 'https:', 'udp:']);

function validateUrlLine(raw, label, allowed) {
  const value = String(raw || '').trim();
  if (!value) return null;
  if (/[\r\0]/.test(value)) return `${label}不能包含控制字符`;
  // 裸域名补 https 兜底（配置里也建议写完整协议）
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
  let url;
  try {
    url = new URL(candidate);
  } catch {
    return `${label}「${value}」不是有效地址`;
  }
  if (!allowed.has(url.protocol)) {
    return `${label}「${value}」仅支持 ${[...allowed].map(s => s.replace(':', '')).join('/')} 协议`;
  }
  if (url.username || url.password) return `${label}不允许包含用户名密码`;
  return null;
}

const rules = {
  name: [{ required: true, message: '请输入名称', trigger: 'blur' }],
  domainsText: [
    {
      validator: (rule, value, callback) => {
        const domains = String(value || '').split('\n').map(s => s.trim()).filter(Boolean);
        if (domains.length === 0) return callback(new Error('至少输入一个域名'));
        for (const d of domains) {
          const err = validateUrlLine(d, '域名', DOMAIN_SCHEMES);
          if (err) return callback(new Error(err));
        }
        callback();
      },
      trigger: 'blur',
    },
  ],
  trackersText: [
    {
      validator: (rule, value, callback) => {
        const trackers = String(value || '').split('\n').map(s => s.trim()).filter(Boolean);
        for (const t of trackers) {
          const err = validateUrlLine(t, 'Tracker', TRACKER_SCHEMES);
          if (err) return callback(new Error(err));
        }
        callback();
      },
      trigger: 'blur',
    },
  ],
};

function resetForm(item) {
  form.value = item ? {
    name: item.name,
    nickname: item.nickname || '',
    domainsText: Array.isArray(item.domains) ? item.domains.join('\n') : '',
    trackersText: Array.isArray(item.trackers) ? item.trackers.join('\n') : '',
    openDate: item.openDate || '',
    closeDate: item.closeDate || '',
    online: item.online !== undefined ? item.online : false,
    owned: item.owned !== undefined ? item.owned : false,
  } : {
    name: '', nickname: '', domainsText: '', trackersText: '',
    openDate: '', closeDate: '', online: false, owned: false,
  };
}

// 每次打开都按当前 item 重置：连续两次「新增」时 props.item 恒为 null，
// 只监听 item 引用会让上次未提交的内容残留
watch(() => props.visible, (open) => { if (open) resetForm(props.item); }, { immediate: true });
watch(() => props.item, (item) => { if (props.visible) resetForm(item); });

async function submitForm() {
  await formRef.value.validate();
  submitting.value = true;
  try {
    const domains = form.value.domainsText.split('\n').map(s => s.trim()).filter(Boolean);
    const trackers = form.value.trackersText.split('\n').map(s => s.trim()).filter(Boolean);

    const payload = {
      name: form.value.name,
      nickname: form.value.nickname,
      domains,
      trackers,
      openDate: form.value.openDate || '',
      closeDate: form.value.closeDate || '',
      online: form.value.online,
      owned: form.value.owned,
    };

    if (props.item) {
      await updateNavigation(props.item.id, payload);
      ElMessage.success('编辑成功');
    } else {
      await createNavigation(payload);
      ElMessage.success('新增成功');
    }

    emit('update:visible', false);
    emit('saved');
  } catch (e) {
    // 错误已由拦截器处理
  } finally {
    submitting.value = false;
  }
}

async function handleDelete() {
  if (!props.item) return;
  try {
    await ElMessageBox.confirm(`确定删除导航「${props.item.name}」吗？`, '提示', {
      type: 'warning',
      confirmButtonText: '确定删除',
      cancelButtonText: '取消',
    });
    deleting.value = true;
    await deleteNavigation(props.item.id);
    ElMessage.success('删除成功');
    emit('update:visible', false);
    emit('deleted');
  } catch (e) {
    // 用户取消或错误已由拦截器处理
  } finally {
    deleting.value = false;
  }
}
</script>