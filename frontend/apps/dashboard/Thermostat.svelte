<script lang="ts">
  import { Flame, House, LogOut, Moon, Zap, Minus, Plus, Thermometer, ChevronRight } from '@lucide/svelte'
  import { Spring, prefersReducedMotion } from 'svelte/motion'
  import { measuredMean } from './lib/climate'
  import type { Result } from '../../packages/floorplan/resolve'

  let { results, oninspect }: { results: Map<string, Result>; oninspect: () => void } = $props()
  const reading = $derived(measuredMean(results))
  // This scale represents measured air temperature. The API supplies no setpoint.
  const ticks = Array.from({ length: 73 }, (_, i) => i)
  const needle = new Spring(-132, { stiffness: 0.2, damping: 0.8 })
  let visible = $state(true)
  let element: HTMLElement
  $effect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
    })
    observer.observe(element)
    return () => observer.disconnect()
  })
  $effect(() => {
    const angle = -132 + Math.max(0, Math.min(1, ((reading.value ?? 10) - 10) / 20)) * 264
    void needle.set(angle, { instant: prefersReducedMotion.current || !visible || document.hidden })
  })
  const modes = [
    { name: 'Home', icon: House },
    { name: 'Away', icon: LogOut },
    { name: 'Sleep', icon: Moon },
    { name: 'Boost', icon: Zap },
  ]
</script>

<section class="thermostat" aria-labelledby="climate-heading" bind:this={element}>
  <header class="instrument-head"><h1 id="climate-heading">Home climate</h1></header>
  <div class="dial">
    <svg viewBox="0 0 320 320" aria-hidden="true" class="dial-face">
      <circle cx="160" cy="160" r="147" fill="none" stroke="#51483e" stroke-width=".8" />
      <circle cx="160" cy="160" r="120" fill="none" stroke="#3b332d" stroke-width=".8" />
      {#each ticks as i}
        <path
          d={i % 6 === 0 ? 'M160 18v12' : 'M160 19v6'}
          transform={'rotate(' + (-132 + (264 * i) / 72) + ' 160 160)'}
          stroke={i % 6 === 0 ? '#b6a48e' : '#726558'}
          stroke-width={i % 6 === 0 ? 1.7 : 1}
        />
      {/each}
      {#if reading.value !== null}<g transform={'rotate(' + needle.current + ' 160 160)'}
          ><path d="M160 16v18" stroke="#f0b086" stroke-width="4" stroke-linecap="round" /></g
        >{/if}
    </svg>
    <button type="button" class="dial-center" onclick={oninspect}>
      <Thermometer size={17} aria-hidden="true" />
      <span class="eyebrow">Indoor average</span>
      <span
        class="temperature"
        aria-label={reading.value === null
          ? 'Temperature unavailable'
          : reading.value.toFixed(1) + ' degrees Celsius'}
      >
        {#key reading.value}<span class:animate-value={visible && reading.value !== null}
            >{reading.value?.toFixed(1) ?? '—'}</span
          >{/key}<sup>°C</sup>
      </span>
      <span class="dial-note"
        >{reading.count
          ? reading.count + (reading.count === 1 ? ' measured room' : ' measured rooms')
          : 'No fresh readings'}
        <ChevronRight size={11} /></span
      >
    </button>
    <div class="setpoint" aria-label="Target temperature unavailable">
      <button disabled aria-label="Decrease target"><Minus size={14} /></button><span>Target —</span><button
        disabled
        aria-label="Increase target"><Plus size={14} /></button
      >
    </div>
  </div>
  <div class="heating-info">
    <div class="heating-status"><Flame size={16} /> Heating unavailable</div>
    <p class="controller-note">No heating controller connected.</p>
    <fieldset class="modes" disabled>
      <legend class="sr-only">Heating modes unavailable</legend>
      {#each modes as mode}<button type="button"><mode.icon size={17} />{mode.name}</button>{/each}
    </fieldset>
  </div>
</section>
