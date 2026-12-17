import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import {
  getRequestIp,
  hashClickIp,
  parseRecipientToken,
} from "@/lib/tracking/server";

type RedirectRouteProps = {
  params: Promise<{ slug: string }>;
};

export async function GET(request: NextRequest, { params }: RedirectRouteProps) {
  const { slug } = await params;
  const trackedLink = await prisma.trackedLink.findUnique({
    where: { slug },
    select: {
      id: true,
      workspaceId: true,
      automationId: true,
      destinationUrl: true,
      automation: {
        select: {
          instagramAccountId: true,
        },
      },
    },
  });

  if (!trackedLink) {
    return NextResponse.redirect(new URL("/", request.url), { status: 302 });
  }

  const click = await prisma.linkClick.create({
    data: {
      workspaceId: trackedLink.workspaceId,
      automationId: trackedLink.automationId,
      instagramAccountId: trackedLink.automation.instagramAccountId,
      trackedLinkId: trackedLink.id,
      ipHash: hashClickIp(getRequestIp(request)),
      recipientHash: parseRecipientToken(
        new URL(request.url).searchParams.get("r")
      ),
      userAgent: request.headers.get("user-agent"),
      referrer: request.headers.get("referer"),
    },
  });

  return NextResponse.redirect(withClickTag(trackedLink.destinationUrl, click?.id), {
    status: 302,
  });
}

// A marketing link (one with utm_source) carries this click's id in utm_term,
// so a sale on the checkout can be matched to the exact click, even days later.
function withClickTag(destination: string, clickId?: string) {
  if (!clickId) return destination;
  try {
    const url = new URL(destination);
    if (!url.searchParams.has("utm_source") || url.searchParams.has("utm_term")) {
      return destination;
    }
    url.searchParams.set("utm_term", `kr-${clickId}`);
    return url.toString();
  } catch {
    return destination;
  }
}
