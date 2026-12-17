import Sidebar from "@/components/Sidebar";
import Toaster from "@/components/Toaster";
import StatusBanner from "@/components/StatusBanner";

export default function ShopLayout({ children }) {
  return (
    <div className="app">
      <Sidebar />
      <main className="main">
        <StatusBanner />
        {children}
      </main>
      <Toaster />
    </div>
  );
}
