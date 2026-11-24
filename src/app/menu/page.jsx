import DigitalMenu from '@/components/menu/DigitalMenu';

export const metadata = {
  title: "Dawat Restaurant - Menu",
  description: "The full Dawat Restaurant menu with prices.",
};

// Keep the designed cream look: stops Samsung Internet / Chrome "dark mode for websites"
// from force-darkening this page on phones set to dark mode.
export const viewport = {
  colorScheme: 'only light',
  themeColor: '#efe3cc',
};

export default function MenuPage() {
  return <DigitalMenu />;
}

