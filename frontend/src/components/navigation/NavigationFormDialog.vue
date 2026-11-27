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
      <el-form-item label="图标 URL">
        <el-input v-model="form.iconUrl" placeholder="可手动指定图标地址，留空自动获取" />
      </el-form-item>
      <el-form-item label="Trackers">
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
  iconUrl: '',
  trackersText: '',
  openDate: '',
  closeDate: '',
  online: false,
  owned: false,
});

const rules = {
  name: [{ required: true, message: '请输入名称', trigger: 'blur' }],
  domainsText: [
    {
      validator: (rule, value, callback) => {
        const domains = value.split('\n').map(s => s.trim()).filter(Boolean);
        if (domains.length === 0) callback(new Error('至少输入一个域名'));
        else callback();
      },
      trigger: 'blur',
    },
  ],
};

// 监听 props.item 变化，初始化表单
watch(
  () => props.item,
  (item) => {
    if (props.visible) {
      if (item) {
        form.value = {
          name: item.name,
          nickname: item.nickname || '',
          domainsText: Array.isArray(item.domains) ? item.domains.join('\n') : '',
          iconUrl: item.iconUrl || '',
          trackersText: Array.isArray(item.trackers) ? item.trackers.join('\n') : '',
          openDate: item.openDate || '',
          closeDate: item.closeDate || '',
          online: item.online !== undefined ? item.online : false,
          owned: item.owned !== undefined ? item.owned : false,
        };
      } else {
        form.value = {
          name: '',
          nickname: '',
          domainsText: '',
          iconUrl: '',
          trackersText: '',
          openDate: '',
          closeDate: '',
          online: false,
          owned: false,
        };
      }
    }
  },
  { immediate: true }
);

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
      iconUrl: form.value.iconUrl || null,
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