import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { Toaster } from "react-hot-toast";
import GlobalStyles from "./Styles/GlobalStyles";
import AppLayout from "./ui/AppLayout";
import ProtectedRoute from "./ui/ProtectedRoute";
import AdminRoute from "./ui/AdminRoute";
import Loader from "./ui/Loader";
import ErrorBoundary from "./ui/ErrorBoundary";
import { DarkModeProvider } from "./Context/DarkModeContext";

// Lazy load pages
const Home = lazy(() => import("./Pages/Home"));
const Collections = lazy(() => import("./Pages/Collections"));
const AboutUs = lazy(() => import("./Pages/About"));
const Cart = lazy(() => import("./Pages/Cart"));
const Account = lazy(() => import("./Pages/Account"));
const Orders = lazy(() => import("./Pages/Orders"));
const PlaceOrder = lazy(() => import("./Pages/PlaceOrder"));
const FullProductDetails = lazy(() => import("./Pages/FullProductDetails"));
const Login = lazy(() => import("./Pages/Login"));
const PrivacyPolicy = lazy(() => import("./Pages/PrivacyPolicy"));
const PageNotFound = lazy(() => import("./Pages/PageNotFound"));

// Admin Multi-Page Architecture
const AdminLayout = lazy(() => import("./Features/Admin/AdminLayout"));
const AdminHome = lazy(() => import("./Pages/Admin/AdminHome"));
const AdminProducts = lazy(() => import("./Pages/Admin/AdminProducts"));
const AdminOrders = lazy(() => import("./Pages/Admin/AdminOrders"));
const AdminAnalytics = lazy(() => import("./Pages/Admin/AdminAnalytics"));
const AdminPromos = lazy(() => import("./Pages/Admin/AdminPromos"));
const AdminProfile = lazy(() => import("./Pages/Admin/AdminProfile"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,
    },
  },
});

// Dynamic Page Titles
const DynamicTitle = () => {
  const location = useLocation();

  useEffect(() => {
    const titles = {
      "/": "Forever Radiant - Home",
      "/home": "Forever Radiant - Home",
      "/collection": "Forever Radiant - Collection",
      "/about": "Forever Radiant - About Us",
      "/cart": "Forever Radiant - Your Cart",
      "/place-order": "Forever Radiant - Place Orders",
      "/account": "Forever Radiant - Your Account",
      "/order": "Forever Radiant - Orders",
      "/admin": "Forever Radiant - Admin Overview",
      "/admin/products": "Forever Radiant - Products Management",
      "/admin/orders": "Forever Radiant - Orders & Fulfillment",
      "/admin/analytics": "Forever Radiant - Visual Analytics",
      "/admin/promos": "Forever Radiant - Promo Codes",
      "/admin/profile": "Forever Radiant - Admin Profile",
      "/login": "Forever Radiant - Login",
      "/signup": "Forever Radiant - Sign Up",
      "/privacyPolicy": "Forever Radiant - Privacy Policy",
      "/privacy-policy": "Forever Radiant - Privacy Policy",
      "/privacypolicy": "Forever Radiant - Privacy Policy",
    };

    if (location.pathname.startsWith("/productDetails")) {
      document.title = "Forever Radiant - Product Details";
      return;
    }

    document.title = titles[location.pathname] || "Forever Radiant";
  }, [location.pathname]);

  return null;
};

export default function App() {
  return (
    <DarkModeProvider>
      <QueryClientProvider client={queryClient}>
        {import.meta.env.DEV && <ReactQueryDevtools initialIsOpen={false} />}
        <GlobalStyles />
        <Toaster
          position="top-center"
          reverseOrder={false}
          gutter={12}
          containerStyle={{ margin: "8px" }}
          toastOptions={{
            duration: 3000,
            style: {
              fontSize: "14px",
              maxWidth: "500px",
              padding: "12px 18px",
              borderRadius: "8px",
            },
          }}
        />
        <ErrorBoundary>
          <BrowserRouter>
            <DynamicTitle />
            <Suspense fallback={<div><Loader /></div>}>
              <Routes>
                <Route element={<AppLayout />}>
                  <Route index element={<Navigate replace to="home" />} />
                  <Route path="home" element={<Home />} />
                  <Route path="collection" element={<Collections />} />
                  <Route path="about" element={<AboutUs />} />
                  <Route element={<ProtectedRoute />}>
                    <Route path="cart" element={<Cart />} />
                    <Route path="place-order" element={<PlaceOrder />} />
                    <Route path="order" element={<Orders />} />
                    <Route path="orders" element={<Navigate replace to="/order" />} />
                    <Route path="account" element={<Account />} />
                  </Route>
                  {/* Protected Admin Routes */}
                  <Route element={<AdminRoute />}>
                    <Route path="admin" element={<AdminLayout />}>
                      <Route index element={<AdminHome />} />
                      <Route path="products" element={<AdminProducts />} />
                      <Route path="orders" element={<AdminOrders />} />
                      <Route path="analytics" element={<AdminAnalytics />} />
                      <Route path="promos" element={<AdminPromos />} />
                      <Route path="profile" element={<AdminProfile />} />
                    </Route>
                  </Route>
                  <Route path="/productDetails/:productId" element={<FullProductDetails />} />
                  <Route path="*" element={<PageNotFound />} />
                </Route>
                <Route path="login" element={<Login />} />
                <Route path="signup" element={<Login defaultTab="signup" />} />
                <Route path="privacyPolicy" element={<PrivacyPolicy />} />
                <Route path="privacy-policy" element={<PrivacyPolicy />} />
                <Route path="privacypolicy" element={<PrivacyPolicy />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </ErrorBoundary>
      </QueryClientProvider>
    </DarkModeProvider>
  );
}
