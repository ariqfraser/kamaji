<script lang="ts">
  import { Drawer as DrawerPrimitive } from 'vaul-svelte'
  let { children, ...props }: DrawerPrimitive.ContentProps = $props()
</script>

<DrawerPrimitive.Portal>
  <DrawerPrimitive.Overlay class="sheet-scrim" />
  <DrawerPrimitive.Content class="sheet-panel" {...props}>
    <div class="sheet-grip" aria-hidden="true"></div>
    {@render children?.()}
  </DrawerPrimitive.Content>
</DrawerPrimitive.Portal>
