import { useNavigation } from './navigation/useNavigation'
import { Routes, Route, Navigate } from 'react-router-dom'
import ShopperLayout from './components/ShopperLayout'
import ProducerLayout from './components/ProducerLayout'
import Home from './pages/Home'
import Shop from './pages/Shop'
import ProductPage from './pages/ProductPage'
import ExploreCuts from './pages/ExploreCuts'
import Farms from './pages/Farms'
import FarmPage from './pages/FarmPage'
import Cart from './pages/Cart'
import Checkout from './pages/Checkout'
import RequestSent from './pages/RequestSent'
import Mission from './pages/Mission'
import ForProducers from './pages/ForProducers'
import SignIn from './pages/SignIn'
import Apply from './pages/Apply'
import Today from './pages/producer/Today'
import Orders from './pages/producer/Orders'
import Inventory from './pages/producer/Inventory'
import Batches from './pages/producer/Batches'
import Import from './pages/producer/Import'
import FarmProfile from './pages/producer/FarmProfile'
import { CartProvider, useCart } from "./cart/CartContext";
import RequireProducer from './components/RequireProducer'
import AccountProfile from './pages/producer/AccountProfile'
import './App.css'

function ShopperCartLayout() {
  const { loading, error, packageCount } = useCart()
  return <ShopperLayout livePackageCount={loading || error ? null : packageCount} />
}

// Batches for the signed-in producer's farm only.
function ProducerBatches() {
  const { session } = useNavigation()
  const farmId = session?.user?.app_metadata?.farm_id
  if (!farmId) return <p role="alert">Your account isn't linked to a farm yet.</p>
  return <Batches farmId={farmId} />
}

export default function App() {
  return (
    <Routes>
      <Route element={
          <CartProvider>
            <ShopperCartLayout />
          </CartProvider>
        }>
        <Route path="/" element={<Home />} />
        <Route path="/shop" element={<Shop />} />
        <Route path="/shop/:cutId" element={<ProductPage />} />
        <Route path="/shop/product/:productId" element={<ProductPage />} />
        <Route path="/explore" element={<ExploreCuts />} />
        <Route path="/farms" element={<Farms />} />
        <Route path="/farms/:farmId" element={<FarmPage />} />
        <Route path="/cart" element={<Cart />} />
        <Route path="/checkout" element={<Checkout />} />
        <Route path="/request-sent" element={<RequestSent />} />
        <Route path="/mission" element={<Mission />} />
        <Route path="/producers" element={<ForProducers />} />
        <Route path="/apply" element={<Apply />} />
      </Route>
      <Route element={<ShopperLayout />}><Route path="/sign-in" element={<SignIn />} /></Route>
      <Route path="/producer" element={<RequireProducer><ProducerLayout /></RequireProducer>}>
        <Route index element={<Navigate to="today" replace />} />
        <Route path="today" element={<Today />} />
        <Route path="orders" element={<Orders />} />
        <Route path="inventory" element={<Inventory />} />
        <Route path="batches" element={<ProducerBatches />} />
        <Route path="import" element={<Import />} />
        <Route path="profile" element={<FarmProfile />} />
        <Route path="account" element={<AccountProfile />} />
      </Route>
    </Routes>
  )
}
