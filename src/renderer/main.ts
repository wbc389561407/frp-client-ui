import { createApp, defineComponent } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHashHistory } from 'vue-router'
import App from './App.vue'
import Settings from './views/Settings.vue'
import Downloads from './views/Downloads.vue'
import './style.css'

const Empty = defineComponent({ render: () => null })

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'main', component: Empty },
    { path: '/downloads', name: 'downloads', component: Downloads },
    { path: '/settings', name: 'settings', component: Settings },
  ],
})

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.mount('#app')
