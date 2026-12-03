<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{
  modelValue: File[]
  disabled?: boolean
}>()
const emit = defineEmits<{
  'update:modelValue': [files: File[]]
}>()

const error = ref<string | null>(null)
const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])
const maxBytes = 5 * 1024 * 1024
const maxFiles = 5

function onFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const selected = Array.from(input.files ?? [])
  input.value = ''
  error.value = null

  const combined = [...props.modelValue]
  const seen = new Set(combined.map((file) => `${file.name}:${file.size}:${file.lastModified}`))
  const invalid: string[] = []
  for (const file of selected) {
    const key = `${file.name}:${file.size}:${file.lastModified}`
    if (!allowedTypes.has(file.type)) {
      invalid.push(`${file.name}: formato no permitido (usa JPEG, PNG o WebP).`)
    } else if (file.size < 1 || file.size > maxBytes) {
      invalid.push(`${file.name}: debe pesar entre 1 byte y 5 MB.`)
    } else if (!seen.has(key) && combined.length >= maxFiles) {
      invalid.push(`Solo se permiten ${maxFiles} fotos por incidencia.`)
    } else if (!seen.has(key)) {
      combined.push(file)
      seen.add(key)
    }
  }
  emit('update:modelValue', combined)
  if (invalid.length) error.value = invalid.join(' ')
}

function removeFile(index: number) {
  emit(
    'update:modelValue',
    props.modelValue.filter((_, fileIndex) => fileIndex !== index)
  )
}
</script>

<template>
  <div class="evidence-input">
    <label class="field">
      <span>Fotografías (máximo 5 · 5 MB cada una)</span>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        :disabled="disabled"
        @change="onFiles"
      />
    </label>
    <p v-if="error" class="evidence-input__error" role="alert">{{ error }}</p>
    <ul v-if="modelValue.length" class="evidence-input__list">
      <li v-for="(file, index) in modelValue" :key="`${file.name}:${file.lastModified}`">
        <span>{{ file.name }} · {{ (file.size / 1024 / 1024).toFixed(2) }} MB</span>
        <button
          type="button"
          class="evidence-input__remove"
          :disabled="disabled"
          :aria-label="`Quitar ${file.name}`"
          @click="removeFile(index)"
        >
          Quitar
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.evidence-input {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.evidence-input__list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
}

.evidence-input__list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.evidence-input__remove {
  border: 0;
  background: none;
  color: var(--danger);
}

.evidence-input__error {
  margin: 0;
  color: var(--danger);
  font-size: 12px;
}
</style>
