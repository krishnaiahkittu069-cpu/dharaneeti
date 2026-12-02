import time
from fastapi import APIRouter, HTTPException
from database import get_connection

router = APIRouter()

# Default airline if the page does not send one (the page sends the one picked in the dropdown)
MY_AIRLINE = "Vistara"


# historical_fares never changes while the app runs, so we calculate the
# dashboard once and reuse it. It is rebuilt only after CACHE_SECONDS.
CACHE_SECONDS = 60 * 60
_cache = {}      # one cached dashboard per airline: {airline: (time, data)}


def run_query(cursor, sql, params=()):
    """Run one SQL query on an already-open cursor and return the rows."""
    cursor.execute(sql, params)
    return cursor.fetchall()


@router.get("/dashboard/market")
def market_dashboard(airline: str = MY_AIRLINE):
    now = time.time()
    saved = _cache.get(airline)
    if saved is None or now - saved[0] > CACHE_SECONDS:
        data = build_dashboard(airline)
        _cache[airline] = (now, data)
        return data
    return saved[1]


def build_dashboard(airline):
    # ONE database connection for all 7 queries (was 7 connections)
    connection = get_connection()
    cursor = connection.cursor(dictionary=True)
    try:
        return _build_dashboard(cursor, airline)
    finally:
        cursor.close()
        connection.close()


def _build_dashboard(cursor, airline):

    my_airline = airline

    # 1) Busiest routes
    busiest_routes = run_query(cursor, """
        SELECT source_city, destination_city, COUNT(*) AS total_flights
        FROM historical_fares
        GROUP BY source_city, destination_city
        ORDER BY total_flights DESC
        LIMIT 5
    """)

    # 2) Popular destinations
    destinations = run_query(cursor, """
        SELECT destination_city, COUNT(*) AS total_flights
        FROM historical_fares
        GROUP BY destination_city
        ORDER BY total_flights DESC
    """)

    # 3) Class-wise average fare
    class_fare = run_query(cursor, """
        SELECT travel_class, ROUND(AVG(price)) AS average_fare
        FROM historical_fares
        GROUP BY travel_class
    """)

    # 4) Average fare for every "days left" value, per class
    days_left_fare = run_query(cursor, """
        SELECT days_left, travel_class, ROUND(AVG(price)) AS average_fare
        FROM historical_fares
        GROUP BY days_left, travel_class
        ORDER BY days_left
    """)

    # 5) Competitor position: Economy average fare of every airline
    airline_economy = run_query(cursor, """
        SELECT airline, ROUND(AVG(price)) AS average_fare
        FROM historical_fares
        WHERE travel_class = 'Economy'
        GROUP BY airline
        ORDER BY average_fare
    """)

    # 6) Economy average fare by departure time
    departure_economy = run_query(cursor, """
        SELECT departure_time, ROUND(AVG(price)) AS average_fare
        FROM historical_fares
        WHERE travel_class = 'Economy'
        GROUP BY departure_time
    """)

    # 7) Revenue by route for MY airline
    revenue_by_route = run_query(cursor, """
        SELECT source_city, destination_city, SUM(price) AS revenue
        FROM historical_fares
        WHERE airline = %s
        GROUP BY source_city, destination_city
        ORDER BY revenue DESC
        LIMIT 8
    """, (my_airline,))

    return {
        "my_airline": my_airline,
        "busiest_routes": busiest_routes,
        "destinations": destinations,
        "class_fare": class_fare,
        "days_left_fare": days_left_fare,
        "airline_economy": airline_economy,
        "departure_economy": departure_economy,
        "revenue_by_route": revenue_by_route,
    }