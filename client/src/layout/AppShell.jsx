import { useMemo, useState } from 'react'
import { Outlet } from 'react-router'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import ReturnToMeeting from '@/pages/appointments/ReturnToMeeting'
import { BreadcrumbsContext } from './breadcrumbs-context'
import CommandPalette from './CommandPalette'
import Sidebar from './Sidebar'
import TopBar from './TopBar'

// The frame around every logged-in page: sidebar, top bar, and the page itself.
export default function AppShell() {
  const [breadcrumbs, setBreadcrumbs] = useState([])
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const breadcrumbsValue = useMemo(() => ({ breadcrumbs, setBreadcrumbs }), [breadcrumbs])

  return (
    <BreadcrumbsContext.Provider value={breadcrumbsValue}>
      <div className="flex min-h-svh">
        <aside className="sticky top-0 hidden h-svh w-60 shrink-0 border-r bg-sidebar lg:block">
          <Sidebar />
        </aside>

        {/* Small screens: the sidebar opens as a sheet from the menu button. */}
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="left" className="w-64 bg-sidebar p-0">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <SheetDescription className="sr-only">Main navigation</SheetDescription>
            <Sidebar onNavigate={() => setMenuOpen(false)} />
          </SheetContent>
        </Sheet>

        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar onOpenPalette={() => setPaletteOpen(true)} onOpenMenu={() => setMenuOpen(true)} />
          <main className="flex flex-1 flex-col gap-5 px-4 py-7 sm:px-9">
            <Outlet />
          </main>
        </div>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <ReturnToMeeting />
    </BreadcrumbsContext.Provider>
  )
}
