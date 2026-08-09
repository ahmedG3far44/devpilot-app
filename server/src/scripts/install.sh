#!/usr/bin/env bash

set -e

echo "Updating packages..."

sudo apt-get update
sudo apt-get upgrade -y

####################################################
# Basic packages
####################################################

sudo apt-get install -y \
git \
curl \
nginx \
certbot \
build-essential

####################################################
# Install NVM
####################################################

if [ ! -d "$HOME/.nvm" ]; then

curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash

fi

export NVM_DIR="$HOME/.nvm"

source "$NVM_DIR/nvm.sh"

####################################################
# Install latest Node.js
####################################################

nvm install --lts

nvm use --lts

nvm alias default lts/*

####################################################
# npm
####################################################

npm install -g npm

####################################################
# PM2
####################################################

npm install -g pm2

####################################################
# Enable nginx
####################################################

sudo systemctl enable nginx

sudo systemctl start nginx

####################################################
# Machine Information
####################################################

CPU_MODEL=$(lscpu | awk -F: '/Model name/ {print $2}' | sed 's/^[ \t]*//')

CPU_CORES=$(nproc)

RAM_TOTAL=$(free -h | awk '/Mem:/ {print $2}')

RAM_AVAILABLE=$(free -h | awk '/Mem:/ {print $7}')

DISK_TOTAL=$(df -h / | awk 'NR==2 {print $2}')

DISK_AVAILABLE=$(df -h / | awk 'NR==2 {print $4}')

HOSTNAME=$(hostname)

OS=$(grep PRETTY_NAME /etc/os-release | cut -d= -f2 | tr -d '"')

NODE_VERSION=$(node -v)

NPM_VERSION=$(npm -v)

PM2_VERSION=$(pm2 -v)

NGINX_VERSION=$(nginx -v 2>&1 | awk -F/ '{print $2}')

cat > machine-info.json <<EOF
{
  "hostname":"$HOSTNAME",
  "os":"$OS",
  "cpu":{
    "model":"$CPU_MODEL",
    "cores":$CPU_CORES
  },
  "ram":{
    "total":"$RAM_TOTAL",
    "available":"$RAM_AVAILABLE"
  },
  "storage":{
    "total":"$DISK_TOTAL",
    "available":"$DISK_AVAILABLE"
  },
  "software":{
    "node":"$NODE_VERSION",
    "npm":"$NPM_VERSION",
    "pm2":"$PM2_VERSION",
    "nginx":"$NGINX_VERSION"
  }
}
EOF

echo ""
echo "Installation Complete."
echo ""
cat machine-info.json
