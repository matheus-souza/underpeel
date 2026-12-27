/** Phone screens of an app with 5 to 10 elements: what the cuts of the likeness must tell apart. */
import type { DesignNode } from '../src/node.ts';

type Make = (y: number) => DesignNode;

let ids = 0;
const node = (type: string, y: number, height: number, over: Partial<DesignNode>): DesignNode =>
  ({ id: `7:${++ids}`, name: '', type, absoluteBoundingBox: { x: 0, y, width: 375, height }, ...over });

const text = (characters: string): Make => y => node('TEXT', y, 20, { characters });
const image = (imageRef: string): Make => y => node('RECTANGLE', y, 200, { fills: [{ type: 'IMAGE', imageRef }] });
const use = (component: string, label?: string, state = 'Default'): Make => y => node('INSTANCE', y, 40, {
  component, componentKey: component,
  // As in a design system: most instances have the default variant, of more than one property.
  componentProperties: { State: { type: 'VARIANT', value: state }, Size: { type: 'VARIANT', value: 'Medium' } },
  ...(label === undefined ? {} : { children: [text(label)(y)] }),
});

/** A status bar, the header, the content and, when asked, a tab bar at the bottom. */
function screen(title: string, content: Make[], tabs = false): DesignNode {
  const top = [use('Status bar'), use('Header', title), ...content].map((make, i) => make(i * 48));
  const bottom = tabs ? [use('Tab bar', 'Home')(772)] : [];
  return node('FRAME', 0, 812, { layoutMode: 'VERTICAL', children: [...top, ...bottom] });
}

const success = [use('Icon', undefined, 'Success'), text('Payment done'), text('Your order is on its way'), use('Button', 'Track order')];
const fields = [use('Input', 'Email'), use('Input', 'Password')];
const orders = [use('Card', 'Order 1'), use('Card', 'Order 2'), use('Card', 'Order 3')];

export const SMALL = {
  success: screen('Order', [image('photo'), ...success]),
  successNoPhoto: screen('Order', success),
  successOtherPhoto: screen('Order', [image('other'), ...success]),
  successReceiptError: screen('Order', [image('photo'), ...success, use('Banner', 'Could not send the receipt')]),
  successDisabled: screen('Order', [image('photo'), ...success.slice(0, 3), use('Button', 'Track order', 'Disabled')]),
  successCoupon: screen('Order', [image('photo'), ...success, text('10% off your next order'), use('Button', 'Use coupon'), text('Valid today')]),
  failure: screen('Order', [use('Icon', undefined, 'Error'), text('Payment failed'), text('Try another card'), use('Button', 'Retry')]),
  login: screen('Sign in', [...fields, use('Button', 'Sign in'), text('Forgot your password?')]),
  loginError: screen('Sign in', [...fields, text('Wrong password'), use('Button', 'Sign in'), text('Forgot your password?')]),
  loginDisabled: screen('Sign in', [...fields, use('Button', 'Sign in', 'Disabled'), text('Forgot your password?')]),
  loginLoading: screen('Sign in', [...fields, use('Button', 'Sign in', 'Loading'), use('Spinner'), text('Forgot your password?')]),
  address: screen('Address', [use('Input', 'Street'), use('Input', 'City'), use('Button', 'Save address')]),
  payment: screen('Payment card', [use('Input', 'Card number'), use('Input', 'Expiry date'), use('Button', 'Pay now')]),
  settings: screen('Settings', [use('Row', 'Notifications'), use('Row', 'Language'), use('Row', 'Privacy')], true),
  help: screen('Help', [use('Row', 'Contact us'), use('Row', 'Common questions'), use('Row', 'Terms')], true),
  signup: screen('Create account', [use('Input', 'Name'), ...fields, use('Button', 'Sign up'), text('I accept the terms')]),
  orders: screen('Orders', orders, true),
  ordersOneLess: screen('Orders', orders.slice(1), true),
  ordersEmpty: screen('Orders', [use('Icon', undefined, 'Empty'), text('No orders yet'), use('Button', 'Shop')], true),
  ordersLoading: screen('Orders', [use('Spinner'), text('Loading your orders')], true),
  profile: screen('Profile', [use('Avatar'), text('Ana'), use('Button', 'Edit'), use('Button', 'Sign out')], true),
} satisfies Record<string, DesignNode>;

export type SmallName = keyof typeof SMALL;

/** The variations of one screen. */
export const STATES: SmallName[][] = [
  ['success', 'successNoPhoto', 'successOtherPhoto', 'successReceiptError', 'successDisabled', 'successCoupon'],
  ['login', 'loginError', 'loginDisabled', 'loginLoading'],
  ['orders', 'ordersOneLess'],
];
/** States that change nearly all of the screen: no content says that they are one screen. */
export const FAR: SmallName[] = ['ordersEmpty', 'ordersLoading'];
