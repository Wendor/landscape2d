import { createApp } from 'vue'
import App from './ui/App.vue'
import './ui/style.css'

// Editor shortcuts should not turn a pointer focus into a navigation indicator.
window.addEventListener('pointerdown', () => {
  document.documentElement.setAttribute('data-pointer-navigation', '')
}, { capture: true })

window.addEventListener('keydown', (event) => {
  if (event.key === 'Tab') {
    document.documentElement.removeAttribute('data-pointer-navigation')
  }
}, { capture: true })

createApp(App).mount('#app')
