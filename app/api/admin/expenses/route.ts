import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/pool';
import { requireScreen } from '@/lib/admin-session';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireScreen(request, 'expenses');
  if (auth.error) return auth.error;

  const admin = auth.member.role === 'admin';
  const { rows } = await query(
    `SELECT id, user_id, staff_name, staff_email, amount::float AS amount, description, spent_on, created_at
       FROM staff_expenses
      WHERE ($1::boolean OR user_id = $2)
      ORDER BY spent_on DESC, created_at DESC
      LIMIT 300`,
    [admin, auth.member.id]
  );
  return NextResponse.json({ expenses: rows, canSeeAll: admin });
}

export async function POST(request: NextRequest) {
  const auth = await requireScreen(request, 'expenses');
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => ({}));
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 400) : '';
  const amount = Number(body.amount);
  const spentOn = typeof body.spentOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.spentOn)
    ? body.spentOn
    : new Date().toISOString().slice(0, 10);

  if (!description) return NextResponse.json({ error: 'Write what the money was used for.' }, { status: 400 });
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
    return NextResponse.json({ error: 'Enter the amount in cedis.' }, { status: 400 });
  }

  const { rows } = await query(
    `INSERT INTO staff_expenses (user_id, staff_name, staff_email, amount, description, spent_on)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [auth.member.id, auth.member.name, auth.member.email, Math.round(amount * 100) / 100, description, spentOn]
  );
  return NextResponse.json({ id: rows[0]?.id, message: 'Expense recorded.' });
}
