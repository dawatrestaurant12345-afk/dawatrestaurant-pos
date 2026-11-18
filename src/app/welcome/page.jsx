import GuestWelcome from '@/components/menu/GuestWelcome';
import { activeRestaurant } from '@/server/auth';
import { guestLinks } from '@/server/mappers';

export const metadata = {
  title: 'Dawat Restaurant – Welcome',
  description: 'Menu, Wi-Fi, Instagram, WhatsApp and Google reviews for Dawat Restaurant.',
};

// The page the table QR code opens (public, no login).
export default async function WelcomePage() {
  const restaurant = await activeRestaurant();
  return <GuestWelcome name={restaurant?.name} links={restaurant ? guestLinks(restaurant) : guestLinks({})} />;
}
