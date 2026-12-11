import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { AuthProvider } from '@/contexts/AuthContext'
import { RequireAuth } from '@dangbo/components/RequireAuth'
import { PublicLayout } from '@dangbo/components/PublicLayout'
import HomePage from '@dangbo/pages/HomePage'
import CategoryPage from '@dangbo/pages/CategoryPage'
import LoginPage from '@dangbo/pages/LoginPage'
import { InternalHomePage } from '@dangbo/pages/InternalPages'
import { ROUTER_BASENAME } from '@dangbo/lib/site'
import { PartyProvider } from '@dangbo/lib/PartyContext'
import ActivityPage from '@dangbo/pages/ActivityPage'
import AdminPage from '@dangbo/pages/AdminPage'
import ReviewPage from '@dangbo/pages/ReviewPage'
import CouncilPage from '@dangbo/pages/CouncilPage'
import DocumentsPage from '@dangbo/pages/DocumentsPage'
import PostPage from '@dangbo/pages/PostPage'
import PublicPostsPage from '@dangbo/pages/PublicPostsPage'
import ReportsPage from '@dangbo/pages/ReportsPage'

const guard = (el: JSX.Element) => <RequireAuth>{el}</RequireAuth>

function NotFound() {
  return (
    <PublicLayout>
      <div className="rounded-xl border bg-white p-8 text-center shadow-sm">
        <p className="text-lg font-semibold">Không tìm thấy trang</p>
        <Link to="/" className="mt-2 inline-block text-sm text-party-red underline">Về trang chủ</Link>
      </div>
    </PublicLayout>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <PartyProvider>
      <BrowserRouter basename={ROUTER_BASENAME}>
        <Routes>
          {/* Cổng công khai */}
          <Route path="/" element={<HomePage />} />
          <Route path="/chuyen-muc/:slug" element={<CategoryPage />} />
          <Route path="/tin/:id" element={<PostPage />} />
          <Route path="/dang-nhap" element={<LoginPage />} />

          {/* Nội bộ (bắt buộc đăng nhập) */}
          <Route path="/noi-bo" element={guard(<InternalHomePage />)} />
          <Route path="/noi-bo/chi-bo/hoat-dong" element={guard(<ActivityPage />)} />
          <Route path="/noi-bo/quan-tri" element={guard(<AdminPage />)} />
          <Route path="/noi-bo/chi-bo/kiem-tra" element={guard(<ReviewPage />)} />
          <Route path="/noi-bo/dang-uy" element={guard(<CouncilPage />)} />
          <Route path="/noi-bo/van-ban" element={guard(<DocumentsPage />)} />
          <Route path="/noi-bo/tin-cong-khai" element={guard(<PublicPostsPage />)} />
          <Route path="/noi-bo/bao-cao" element={guard(<ReportsPage />)} />

          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
      </PartyProvider>
    </AuthProvider>
  )
}
