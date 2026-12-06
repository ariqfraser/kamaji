import { mount } from 'svelte'
import App from './App.svelte'
import '../../packages/components/style.css'

mount(App, { target: document.getElementById('app')! })
