import {
  LayoutDashboard, GitCompareArrows, FileBarChart2, Sparkles, MessageCircle, Share2, UsersRound, Settings2, BookImage,
  Facebook, Instagram, Music2, Server, ImagePlus, Radar,
} from 'lucide-react';

export const primaryNavigation = [
  { label: 'Dashboard', to: '/', icon: LayoutDashboard, exact: true },
  { label: 'Social Intelligence', to: '/social-intelligence', icon: Radar },
  { label: 'Facebook', to: '/channels/facebook', icon: Facebook, channel: 'facebook' },
  { label: 'Instagram', to: '/channels/instagram', icon: Instagram, channel: 'instagram' },
  { label: 'TikTok', to: '/channels/tiktok', icon: Music2, channel: 'tiktok' },
  { label: 'Comparación', to: '/comparison', icon: GitCompareArrows },
  { label: 'Reportes', to: '/reports', icon: FileBarChart2 },
  { label: 'Inteligencia Artificial', to: '/ai', icon: Sparkles },
  { label: 'WhatsApp', to: '/whatsapp', icon: MessageCircle },
  { label: 'Conexiones', to: '/connections', icon: Share2 },
  { label: 'Photobook', to: '/photobook', icon: BookImage },
  { label: 'Photo Editor', to: '/photo-editor', icon: ImagePlus },
  { label: 'Usuarios', to: '/users', icon: UsersRound },
  { label: 'Ajustes', to: '/settings', icon: Settings2 },
  { label: 'Servidor', to: '/server-monitoring', icon: Server },
];

export const pageNames = {
  '/': 'Dashboard', '/social-intelligence': 'Social Intelligence', '/comparison': 'Comparación de canales', '/reports': 'Reportes', '/ai': 'Inteligencia Artificial',
  '/whatsapp': 'WhatsApp', '/connections': 'Conexiones', '/photobook': 'Photobook', '/photo-editor': 'Photo Editor', '/users': 'Usuarios', '/settings': 'Ajustes',
  '/server-monitoring': 'Monitoreo del servidor', '/channels/facebook': 'Facebook', '/channels/instagram': 'Instagram', '/channels/tiktok': 'TikTok',
};
