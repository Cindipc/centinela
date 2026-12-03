<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuth } from '@/composables/useAuth'

const { updatePassword, homePath } = useAuth()
const router = useRouter()
const password = ref('')
const confirmation = ref('')
const loading = ref(false)
const error = ref<string | null>(null)
const passwordInput = ref<HTMLInputElement | null>(null)

onMounted(() => passwordInput.value?.focus())

async function submit() {
  error.value = null
  if (password.value.length < 8) {
    error.value = 'La contraseña debe tener al menos 8 caracteres.'
    return
  }
  if (password.value !== confirmation.value) {
    error.value = 'Las contraseñas no coinciden.'
    return
  }

  loading.value = true
  try {
    await updatePassword(password.value)
    await router.replace(homePath.value)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo cambiar la contraseña.'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main class="password-page">
    <form class="card password-page__card" @submit.prevent="submit">
      <h1>Cambia tu contraseña</h1>
      <p class="text-muted">Por seguridad, establece una contraseña nueva antes de continuar.</p>
      <label class="field" for="new-password">Nueva contraseña</label>
      <input
        id="new-password"
        ref="passwordInput"
        v-model="password"
        type="password"
        autocomplete="new-password"
        minlength="8"
        required
      />
      <label class="field" for="confirm-password">Confirma la contraseña</label>
      <input
        id="confirm-password"
        v-model="confirmation"
        type="password"
        autocomplete="new-password"
        minlength="8"
        required
      />
      <p v-if="error" class="password-page__error" role="alert">{{ error }}</p>
      <button class="btn" type="submit" :disabled="loading">
        {{ loading ? 'Guardando...' : 'Cambiar contraseña' }}
      </button>
    </form>
  </main>
</template>

<style scoped>
.password-page {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
}

.password-page__card {
  width: min(100%, 440px);
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 28px;
}

.password-page__card h1,
.password-page__card p {
  margin-top: 0;
}

.password-page__card input {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--input-border);
  border-radius: 10px;
  background: var(--input-bg);
  color: var(--text);
}

.password-page__error {
  color: var(--danger);
}
</style>
