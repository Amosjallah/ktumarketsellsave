# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: women in Ghana buying wigs and hair for themselves, on a phone, paying with Mobile Money. (Confirmed by the owner, 2026-12-03.)

Secondary: wholesale buyers and resellers, and buyers outside Ghana who pay by card.

Staff use the admin section to process orders, sell in store (POS), manage products and message customers by SMS.

## Product Purpose

HairBudget (Hair Budget GH, "HairBudget by Yassi") sells wigs, human hair, extensions, braiding hair, bundles and shapewear, retail and wholesale. The site lets a shopper find a product, pay, and either collect it or have it sent. Success is a paid order with as little typing and as few screens as possible.

## Positioning

Stylish, quality hair at budget-friendly prices, from a real shop in Adenta that customers can walk into. Tagline: "Confidence in every strand".

## Operating Context

- Shop and pickup point: 1 Kwei-Fio St, Adenta Municipality, Ghana.
- Three ways to get an order (confirmed by the owner): store pickup, doorstep delivery in Accra, and delivery outside Accra. Orders to other countries are also accepted.
- Delivery cost is not charged at checkout. Staff contact the customer with the cost after the order.
- Payment: Mobile Money through Moolre (MTN, Telecel, AirtelTigo) and cards or Mobile Money through Hubtel.
- A customer can pay in full or pay half now and the balance on delivery or online later (Pay Balance page).
- Coupons are applied in the cart, not at checkout.
- Customers get help on WhatsApp and by phone on the same number (059 892 8819).

## Capabilities and Constraints

- Next.js 15, Tailwind CSS 3, TypeScript. Plain Postgres behind a Supabase-shaped client.
- Guest checkout is the default. Accounts are optional.
- Email is required on every order (order record and card payments need it).
- Traffic is mobile-first, on mid-range Android phones and variable data connections. Pages must stay light.
- Checkout is one page: how to get the order, contact details, payment. (Confirmed by the owner, 2026-12-03.)

## Brand Commitments

- Name: HairBudget. Colours sampled from the Jumbo Braid pack: forest green #0C4534, deep green #093C2D, cream #EEE5D4, ivory #FFF2CB, gold #DACCA9, ink #292524.
- Type: Outfit for interface text, Playfair Display italic for page titles.
- Icons: Remix Icon.

## Evidence on Hand

- Real product catalogue, prices and images in the database.
- No testimonials, review counts or delivery-time promises are confirmed for checkout. Do not invent them.

## Product Principles

1. Ask only for what the order needs. Pickup needs no address.
2. Phone first. Every screen must work with one thumb on a small Android phone.
3. Say the price and what happens next in plain words before the customer pays.
4. Never promise what staff confirm later (delivery cost, delivery time).
5. The Pay button is the loudest thing on the page.
