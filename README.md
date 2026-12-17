# Portfolio Backend API

Production-ready backend API for personal portfolio website built with Node.js, Express, and MongoDB.

## Features

- 🔐 JWT Authentication with role-based access control
- 📝 Complete CRUD operations for portfolio content
- 📄 PDF generation for certificates with auto-fill
- 🖼️ Image upload and management with Cloudinary
- 📧 Contact form with email notifications and reply functionality
- 🔒 Security: Helmet, rate limiting, XSS protection, mongo sanitization
- 💾 MongoDB with Mongoose ODM
- 🚀 Production-ready with error handling and validation

## Quick Start

### Prerequisites
- Node.js 20.19+, 22.12+, or 24+ (see `package.json` for supported versions)
- MongoDB (local or Atlas)
- Cloudinary account (for image uploads)

### Installation

1. Install dependencies:
```bash
npm install
```

2. Configure environment variables (see Environment Variables section)

3. Set `ADMIN_EMAIL`, `ADMIN_USERNAME` (optional), and a unique `ADMIN_PASSWORD` (at least 8 characters) in `.env`, then create or reset the admin user:
```bash
npm run seed:admin
```

4. Start the server:
```bash
# Production
npm start

# Development with auto-reload
npm run dev
```

To check the backend and the frontend development proxy together, install dependencies in both repositories and run `npm run test:integration` from the backend directory. The check starts a temporary MongoDB instance, creates disposable test records, and disables email. On its first run, it downloads a MongoDB binary.

## Environment Variables

Create a `.env` file in the root directory:

```env
# Database
MONGODB_ATLAS_URI=your_mongodb_connection_string
MONGODB_URI=mongodb://localhost:27017/portfolio

# Admin bootstrap / password reset
ADMIN_EMAIL=your_admin_email@example.com
ADMIN_USERNAME=admin
ADMIN_PASSWORD=choose_a_unique_password

# JWT
JWT_SECRET=your_jwt_secret_key

# Cloudinary
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret

# Email (Optional - for contact form)
EMAIL_USER=your_email@gmail.com
EMAIL_PASS=your_app_password
CONTACT_DISABLE_EMAIL=false

# Server
PORT=3001
FRONTEND_URL=http://localhost:3000
NODE_ENV=production

# Security (Optional)
RATE_LIMIT_DISABLED=false
```

Existing accounts created with the old plaintext password model must be reset with `npm run seed:admin` before they can sign in. The previous authentication accepted any password, so review existing accounts, rotate `JWT_SECRET` to invalidate existing tokens, and rotate exposed credentials before deploying. Public live screenshot generation is disabled; upload project screenshots instead.

## API Endpoints

### Public Endpoints
- `GET /api/v1/hero` - Get hero section
- `GET /api/v1/about` - Get about section with social links
- `GET /api/v1/projects` - Get all projects
- `GET /api/v1/skills` - Get all active skills
- `GET /api/v1/certifications` - Get certifications
- `GET /api/v1/resumes` - Get resumes/CVs
- `GET /api/v1/settings` - Get public site settings
- `POST /api/v1/contact` - Submit contact form

### Admin Endpoints (Requires Authentication)
- `POST /api/v1/admin/auth/login` - Admin login
- `POST /api/v1/admin/hero` - Create/update hero section
- `PUT /api/v1/admin/about` - Update about section (includes social/contact)
- `POST /api/v1/admin/projects` - Create project
- `PUT /api/v1/admin/projects/:id` - Update project
- `DELETE /api/v1/admin/projects/:id` - Delete project
- `POST /api/v1/admin/skills` - Create skill
- `PUT /api/v1/admin/skills/:id` - Update skill
- `POST /api/v1/admin/certifications` - Create certification
- `POST /api/v1/admin/upload/:section/image` - Upload images
- `POST /api/v1/admin/settings` - Update site settings
- `GET /api/v1/admin/contact` - Get all contact messages
- `PUT /api/v1/admin/contact/:id/reply` - Reply to message via email
- And more...

## Project Structure

```
backend/
├── middleware/          # Authentication & validation
├── models/              # Mongoose models
├── routes/              # API route handlers
│   ├── about.js         # About & social/contact
│   ├── auth.js          # Authentication
│   ├── certifications.js # Certificates with PDF
│   ├── contact.js       # Contact form & messages
│   ├── projects.js      # Projects CRUD
│   ├── settings.js      # Site settings
│   ├── skills.js        # Skills management
│   └── ...
├── scripts/             # Database seeding
├── utils/               # Helper functions
├── server.js            # Entry point
└── server-optimized.js  # Express app config
```

## Models

- **User** - Admin users with authentication
- **Hero** - Landing page hero section
- **About** - About section with social links, email, phone, address, custom links
- **Project** - Portfolio projects with images and tech stack
- **Skill** - Technical skills with categories
- **Certification** - Certificates with PDF generation and auto-fill
- **Education** - Educational background
- **Experience** - Work experience
- **Resume** - Resume/CV files with download tracking
- **Institute** - Educational institutions
- **Category** - Project categories
- **Contact** - Contact form submissions with reply capability
- **Setting** - Site-wide settings (logo, favicon, SEO, theme)

## Security Features

- Helmet for HTTP headers security
- Rate limiting (100 requests per 15 minutes)
- XSS protection with xss-clean
- MongoDB injection prevention
- HTTP parameter pollution protection
- CORS configuration
- JWT-based authentication
- Password hashing with bcrypt
- Input validation with express-validator

## Scripts

- `npm start` - Start production server
- `npm run dev` - Start development server with nodemon
- `npm run seed:admin` - Create admin user
- `npm run seed` - Seed dummy data for testing

## Production Deployment

### Prerequisites
1. Set `NODE_ENV=production`
2. Use strong `JWT_SECRET` (min 32 characters)
3. Configure MongoDB Atlas
4. Set up Cloudinary account
5. Configure email service (Gmail with App Password recommended)

### Deployment Platforms

**Recommended:**
- **Railway** - Easy deployment with automatic HTTPS
- **Heroku** - Free tier available, easy Git deployment
- **DigitalOcean** - App Platform or Droplets
- **AWS** - EC2 or Elastic Beanstalk
- **Render** - Modern alternative to Heroku

**Database:**
- **MongoDB Atlas** - Free tier with 512MB storage

**Media Storage:**
- **Cloudinary** - Free tier with 25GB storage

### Deployment Steps (Railway Example)

1. Push code to GitHub
2. Connect Railway to your repo
3. Add environment variables in Railway dashboard
4. Deploy automatically on push

### Docker

Build a production image and run a container locally (use `.env` or pass envs directly):

```bash
# Build (from backend/)
```

> Note: Docker instructions removed — this project no longer includes a maintained Docker image. Please use provider deployments (Railway/Heroku/DigitalOcean) or run locally via `npm start` / `npm run dev`.
```

Notes:
- The server uses the configured `PORT` (default from `.env` or `3001` in development).
-- Puppeteer, Tesseract and Poppler may be required by some utilities; consult your deployment platform for supplying those system packages if needed.


## Development

1. Clone the repository
2. Install dependencies: `npm install`
3. Copy `.env.example` to `.env` and fill in values
4. Seed admin user: `npm run seed:admin`
5. Start dev server: `npm run dev`
6. Access API at `http://localhost:3001`

## License

MIT
