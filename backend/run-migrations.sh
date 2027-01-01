#!/bin/bash
# Run all migrations
echo "Running migrations..."

# Check if psql is available
if command -v psql &> /dev/null; then
    # Run each migration file
    for f in /app/scripts/migrate_*.sql; do
        if [ -f "$f" ]; then
            echo "Running $f..."
            psql "$DATABASE_URL" -f "$f" 2>&1 || echo "Failed: $f"
        fi
    done
else
    echo "psql not available, using node migration script"
    node /app/scripts/migrate.js
fi

echo "Migrations complete!"
