import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  void request;
  void params;
  return NextResponse.json({ error: "Signed PDFs are generated only after employee acceptance and authorized company execution." }, { status: 410 });
}
