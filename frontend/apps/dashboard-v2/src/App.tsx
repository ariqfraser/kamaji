import { lazy, Suspense, useEffect } from "react"
import { HeartPulse, Radio, Settings, Map } from "lucide-react"
import {
  BrowserRouter,
  Link,
  Navigate,
  useLocation,
  Route,
  Routes,
} from "react-router"
import { Provider } from "react-redux"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Separator } from "@/components/ui/separator"
import { store, subscribe } from "./store"

const path = "/analytics/floorplan"

const Floorplan = lazy(() => import("./floorplan/Floorplan"))
const SensorsPage = lazy(() => import("./SensorsPage"))
const SystemPage = lazy(() => import("./system/SystemPage"))
const groups = {
  Analytics: [
    { url: path, title: "Floorplan", icon: Map },
    { url: "/analytics/system", title: "System", icon: HeartPulse },
    { url: "/analytics/sensors", title: "Sensors", icon: Radio },
  ],
  Settings: [
    { url: "/settings/floorplan", title: "Floorplan colours", icon: Settings },
  ],
}
const pages = Object.values(groups).flat()
const ColourSettings = lazy(() => import("./floorplan/ColourSettings"))
function Dashboard() {
  useEffect(subscribe, [])
  const { pathname } = useLocation()
  const current = pages.find((page) => page.url === pathname)
  const { setOpenMobile } = useSidebar()
  if (current?.url === path)
    return (
      <main className="floorplan w-full">
        <Suspense fallback={<p className="p-4">Loading…</p>}>
          <Floorplan />
        </Suspense>
      </main>
    )
  return (
    <>
      <Sidebar collapsible="icon">
        <SidebarHeader className="h-14 justify-center overflow-hidden">
          <div className="flex items-center gap-3 px-1.5 font-heading text-lg font-semibold">
            <i aria-hidden="true" className="kamaji-mark size-5 shrink-0" />
            <span className="group-data-[collapsible=icon]:hidden">Kamaji</span>
          </div>
        </SidebarHeader>
        <SidebarContent>
          {Object.entries(groups).map(([group, items]) => (
            <SidebarGroup key={group}>
              <SidebarGroupLabel>{group}</SidebarGroupLabel>
              <SidebarMenu>
                {items.map(({ url, title, icon: Icon }) => (
                  <SidebarMenuItem key={url}>
                    <SidebarMenuButton
                      isActive={pathname === url}
                      tooltip={title}
                      render={
                        <Link
                          to={url}
                          aria-current={pathname === url ? "page" : undefined}
                          aria-label={title}
                        />
                      }
                      onClick={() => setOpenMobile(false)}
                    >
                      <Icon />
                      <span>{title}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          ))}
        </SidebarContent>
      </Sidebar>
      <SidebarInset className="blueprint-grid h-dvh min-w-0 overflow-hidden">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b bg-background px-4">
          <SidebarTrigger />
          <Separator orientation="vertical" className="data-vertical:h-4" />
          <h1 className="font-medium">{current?.title}</h1>
        </header>
        <Suspense fallback={<p className="p-4">Loading…</p>}>
          <Routes>
            <Route path="/analytics/system" element={<SystemPage />} />
            <Route path="/analytics/sensors" element={<SensorsPage />} />
            <Route path="/settings/floorplan" element={<ColourSettings />} />
            <Route path="*" element={<Navigate replace to={path} />} />
          </Routes>
        </Suspense>
      </SidebarInset>
    </>
  )
}

export default function App() {
  return (
    <Provider store={store}>
      <TooltipProvider>
        <BrowserRouter>
          <SidebarProvider>
            <Dashboard />
          </SidebarProvider>
        </BrowserRouter>
      </TooltipProvider>
    </Provider>
  )
}
