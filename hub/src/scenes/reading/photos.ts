import living from './living-room.jpg';
import breakfast from './breakfast.jpg';
import kitchen from './utensils.jpg';
import desk from './home-office.jpg';

export const rooms = [
  ['日光客厅', 'Living room', living],
  ['居家书桌', 'Home office', desk],
  ['早餐桌', 'Breakfast table', breakfast],
  ['家庭厨房', 'Kitchen', kitchen],
];

export async function photoFrame(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const frame = document.createElement('canvas');
  frame.width = img.naturalWidth;
  frame.height = img.naturalHeight;
  frame.getContext('2d', { alpha: false })!.drawImage(img, 0, 0);
  return frame;
}
