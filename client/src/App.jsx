import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./assets/globals.css";
import Toaster from "./components/Toaster/Toaster.jsx";
import AppLayout from "./components/AppLayout/AppLayout.jsx";
import { Gate, RequireAuth, RequireBusiness, RequireGuest, SessionSync } from "./components/Guards/Guards.jsx";
import Landing from "./pages/Landing/Landing.jsx";
import SignIn from "./pages/Auth/SignIn/SignIn.jsx";
import SignUp from "./pages/Auth/SignUp/SignUp.jsx";
import Businesses from "./pages/Onboarding/Businesses/Businesses.jsx";
import NewBusiness from "./pages/Onboarding/NewBusiness/NewBusiness.jsx";
import Setup from "./pages/Onboarding/Setup/Setup.jsx";
import Dashboard from "./pages/App/Dashboard/Dashboard.jsx";
import Sell from "./pages/App/Sell/Sell.jsx";
import Sales from "./pages/App/Sales/Sales.jsx";
import Products from "./pages/App/Products/Products.jsx";
import Inventory from "./pages/App/Inventory/Inventory.jsx";
import Suppliers from "./pages/App/Suppliers/Suppliers.jsx";
import Staff from "./pages/App/Staff/Staff.jsx";
import Reports from "./pages/App/Reports/Reports.jsx";
import Settings from "./pages/App/Settings/Settings.jsx";
import Tabs from "./pages/App/Tabs/Tabs.jsx";
import TabDetail from "./pages/App/Tabs/TabDetail.jsx";
import HappyHour from "./pages/App/HappyHour/HappyHour.jsx";
import Tables from "./pages/App/Tables/Tables.jsx";
import OrderDetail from "./pages/App/Tables/OrderDetail.jsx";
import Kitchen from "./pages/App/Kitchen/Kitchen.jsx";
import Rooms from "./pages/App/Rooms/Rooms.jsx";
import Bookings from "./pages/App/Bookings/Bookings.jsx";
import BookingDetail from "./pages/App/Bookings/BookingDetail.jsx";

const MGMT = ["OWNER", "MANAGER"];

function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <SessionSync />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route element={<RequireGuest />}>
          <Route path="/signin" element={<SignIn />} />
          <Route path="/signup" element={<SignUp />} />
        </Route>
        <Route element={<RequireAuth />}>
          <Route path="/businesses" element={<Businesses />} />
          <Route path="/businesses/new" element={<NewBusiness />} />
          <Route element={<RequireBusiness />}>
            <Route path="/setup" element={<Gate roles={["OWNER"]}><Setup /></Gate>} />
            <Route path="/app" element={<AppLayout />}>
              <Route index element={<Dashboard />} />
              <Route path="sell" element={<Gate module="sales"><Sell /></Gate>} />
              <Route path="tabs" element={<Gate module="tabs"><Tabs /></Gate>} />
              <Route path="tabs/:id" element={<Gate module="tabs"><TabDetail /></Gate>} />
              <Route path="tables" element={<Gate module="tables"><Tables /></Gate>} />
              <Route path="orders/:id" element={<Gate module="tables"><OrderDetail /></Gate>} />
              <Route path="kitchen" element={<Gate module="kitchen"><Kitchen /></Gate>} />
              <Route path="rooms" element={<Gate module="rooms"><Rooms /></Gate>} />
              <Route path="bookings" element={<Gate module="bookings"><Bookings /></Gate>} />
              <Route path="bookings/:id" element={<Gate module="bookings"><BookingDetail /></Gate>} />
              <Route path="happy-hour" element={<Gate roles={MGMT} module="happyHour"><HappyHour /></Gate>} />
              <Route path="sales" element={<Gate module="sales"><Sales /></Gate>} />
              <Route path="products" element={<Gate roles={MGMT} module="products"><Products /></Gate>} />
              <Route path="inventory" element={<Gate roles={MGMT} module="inventory"><Inventory /></Gate>} />
              <Route path="suppliers" element={<Gate roles={MGMT} module="suppliers"><Suppliers /></Gate>} />
              <Route path="staff" element={<Gate roles={MGMT} module="staff"><Staff /></Gate>} />
              <Route path="reports" element={<Gate roles={MGMT} module="reports"><Reports /></Gate>} />
              <Route path="settings" element={<Gate roles={["OWNER"]}><Settings /></Gate>} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster />
    </BrowserRouter>
  );
}

export default App;
