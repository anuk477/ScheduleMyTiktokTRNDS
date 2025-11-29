FROM node:20-alpine

# 1) App directory
WORKDIR /usr/src/app

# ENV GOOGLE_APPLICATION_CREDENTIALS=service-account.json

# 2) Install dependencies
COPY package*.json ./
RUN npm ci

# 3) Copy the rest of the source code
COPY . .

# 4) Build TypeScript -> dist/
# (this assumes you have "build": "tsc" or similar in package.json)
RUN npm run build

# 5) Expose the port your app listens on
EXPOSE 4000

# 6) Start the compiled server
CMD ["node", "dist/server/index.js"]

ENV NODE_ENV=production
