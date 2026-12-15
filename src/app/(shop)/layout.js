import Sidebar from "@/components/Sidebar";
import Toaster from "@/components/Toaster";

export default function ShopLayout({ children }) {
  return (
    <div className="app">
      <Sidebar />
      <main className="main">{children}</main>
      <Toaster />
    </div>
  );
}
