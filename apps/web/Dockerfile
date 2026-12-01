FROM node:22-slim

WORKDIR /app

# Install workspace packages cleanly from root lockfile
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/web/package.json ./apps/web/
COPY apps/mobile/package.json ./apps/mobile/

RUN npm ci --no-audit --no-fund

# Copy workspace sources (env/secret files excluded via root .dockerignore)
COPY tsconfig.base.json ./
COPY scripts ./scripts
COPY packages ./packages
COPY apps/web ./apps/web
COPY apps/mobile ./apps/mobile

ARG NEXT_PUBLIC_SUPABASE_URL=""
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY=""
ARG NEXT_PUBLIC_AI_API_URL="http://127.0.0.1:8000"
ARG NEXT_PUBLIC_STUDENT_APP_URL="/student"
ARG NEXT_PUBLIC_APP_ENV="development"

ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY \
    NEXT_PUBLIC_AI_API_URL=$NEXT_PUBLIC_AI_API_URL \
    NEXT_PUBLIC_STUDENT_APP_URL=$NEXT_PUBLIC_STUDENT_APP_URL \
    NEXT_PUBLIC_APP_ENV=$NEXT_PUBLIC_APP_ENV \
    NEXT_TELEMETRY_DISABLED=1

RUN npm --workspace @arete/shared run build && npm --workspace @arete/web run build

EXPOSE 3000

CMD ["npm", "--workspace", "@arete/web", "run", "start", "--", "-H", "0.0.0.0", "-p", "3000"]
