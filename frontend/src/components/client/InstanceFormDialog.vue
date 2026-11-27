<template>
  <el-dialog
    :model-value="visible"
    :title="instance ? '编辑实例' : '添加实例'"
    width="560px"
    @update:model-value="v => $emit('update:visible', v)"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="100px">
      <el-form-item label="名称" prop="name">
        <el-input v-model="form.name" placeholder="例如：家里 NAS" />
      </el-form-item>
      <el-form-item label="类型" prop="type">
        <el-select v-model="form.type" @change="onTypeChange">
          <el-option value="transmission">
            <div class="type-option">
              <img src="../../assets/icons/transmission.svg" alt="Transmission" class="type-icon" />
              <span>Transmission</span>
            </div>
          </el-option>
          <el-option value="qbittorrent">
            <div class="type-option">
              <img src="../../assets/icons/qbittorrent.svg" alt="qBittorrent" class="type-icon" />
              <span>qBittorrent</span>
            </div>
          </el-option>
        </el-select>
      </el-form-item>
      <el-form-item label="主机" prop="host">
        <el-input v-model="form.host" placeholder="127.0.0.1" />
      </el-form-item>
      <el-form-item label="端口" prop="port">
        <el-input-number v-model="form.port" :min="1" :max="65535" />
      </el-form-item>
      <el-form-item label="用户名">
        <el-input v-model="form.username" placeholder="admin" />
      </el-form-item>
      <el-form-item label="密码">
        <el-input
          v-model="form.password"
          type="password"
          show-password
          :placeholder="instance ? '留空则不修改' : '请输入密码'"
        />
      </el-form-item>
      <el-form-item label="SSL">
        <el-switch v-model="form.useSSL" />
      </el-form-item>
      <el-form-item label="URL Base">
        <el-input v-model="form.urlBase" placeholder="默认根据类型自动填充" />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="testConnection">测试连接</el-button>
      <el-button @click="$emit('update:visible', false)">取消</el-button>
      <el-button type="primary" :loading="saving" @click="save">保存</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, reactive, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { testInstance } from '../../api/instances';
import { useInstancesStore } from '../../stores/instances';

const props = defineProps({
  visible: Boolean,
  instance: Object,
});
const emit = defineEmits(['update:visible']);

const instancesStore = useInstancesStore();
const formRef = ref();
const saving = ref(false);
const form = reactive({
  name: '',
  type: 'transmission',
  host: '127.0.0.1',
  port: 9091,
  username: '',
  password: '',
  useSSL: false,
  urlBase: '/transmission/rpc',
});

const rules = {
  name: [{ required: true, message: '请输入名称', trigger: 'blur' }],
  type: [{ required: true, message: '请选择类型', trigger: 'change' }],
  host: [{ required: true, message: '请输入主机', trigger: 'blur' }],
  port: [{ required: true, message: '请输入端口', trigger: 'change' }],
};

watch(
  () => props.visible,
  (visible) => {
    if (visible) {
      if (props.instance) {
        Object.assign(form, {
          name: props.instance.name,
          type: props.instance.type,
          host: props.instance.host,
          port: props.instance.port,
          username: props.instance.username,
          password: '',
          useSSL: props.instance.useSSL,
          urlBase: props.instance.urlBase,
        });
      } else {
        Object.assign(form, {
          name: '',
          type: 'transmission',
          host: '127.0.0.1',
          port: 9091,
          username: '',
          password: '',
          useSSL: false,
          urlBase: '/transmission/rpc',
        });
      }
    }
  }
);

function onTypeChange(type) {
  if (type === 'transmission') {
    form.port = 9091;
    form.urlBase = '/transmission/rpc';
  } else {
    form.port = 8080;
    form.urlBase = '';
  }
}

async function testConnection() {
  // 表单校验失败会 reject，必须单独捕获，否则成为未处理 rejection
  try {
    await formRef.value.validate();
  } catch {
    return;
  }
  try {
    await testInstance({
      id: props.instance?.id,
      ...form,
    });
    ElMessage.success('连接成功');
  } catch (e) {
    // 错误提示已由全局拦截器处理
  }
}

async function save() {
  try {
    await formRef.value.validate();
  } catch {
    return;
  }
  saving.value = true;
  try {
    if (props.instance?.id) {
      await instancesStore.updateInstance(props.instance.id, { ...form });
    } else {
      await instancesStore.createInstance({ ...form });
    }
    ElMessage.success('保存成功');
    emit('update:visible', false);
  } catch (e) {
    // 错误提示已由全局拦截器处理
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.type-option {
  display: flex;
  align-items: center;
  gap: 8px;
}
.type-icon {
  width: 16px;
  height: 16px;
}
</style>