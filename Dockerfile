FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 MATERIAL_ATLAS_SAAS_MODE=1
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY . .
ENV PORT=4177
EXPOSE 4177
CMD ["npm", "start"]
