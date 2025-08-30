# Use the official lightweight Node.js 18 image.
# It's a small base image, perfect for production.
FROM node:18-alpine

# Set the working directory for the application
WORKDIR /usr/src/app

# Copy package.json and package-lock.json to the working directory
# This step is cached, which speeds up future builds
COPY package*.json ./

# Install the application's dependencies
RUN npm install

# Copy the rest of the application's source code to the working directory
COPY . .

# Expose the port the app runs on
EXPOSE 3000

# Define the command to run the application
CMD [ "node", "index.js" ]