from fastapi import APIRouter, Depends
from auth import get_current_user
from database import get_connection

router = APIRouter()


def run_query(sql, params=()):
    """Run one SQL query and return the rows as a list of dictionaries."""
    connection = get_connection()
    cursor = connection.cursor(dictionary=True)
    try:
        cursor.execute(sql, params)
        return cursor.fetchall()
    finally:
        cursor.close()
        connection.close()


@router.get("/dashboard/market")
def market_dashboard(current_user: dict = Depends(get_current_user)):

    # The airline the manager chose at registration ("my flight")
    my_airline = current_user["airline"]

    # 1) Busiest routes
    busiest_routes = run_query("""
        SELECT source_city, destination_city, COUNT(*) AS total_flights
        FROM historical_fares
        GROUP BY source_city, destination_city
        ORDER BY total_flights DESC
        LIMIT 5
    """)

    # 2) Popular destinations
    destinations = run_query("""
        SELECT destination_city, COUNT(*) AS total_flights
        FROM historical_fares
        GROUP BY destination_city
        ORDER BY total_flights DESC
    """)

    # 3) Class-wise average fare
    class_fare = run_query("""
        SELECT travel_class, ROUND(AVG(price)) AS average_fare
        FROM historical_fares
        GROUP BY travel_class
    """)

    # 4) Average fare for every "days left" value, per class
    days_left_fare = run_query("""
        SELECT days_left, travel_class, ROUND(AVG(price)) AS average_fare
        FROM historical_fares
        GROUP BY days_left, travel_class
        ORDER BY days_left
    """)

    # 5) Competitor position: Economy average fare of every airline
    airline_economy = run_query("""
        SELECT airline, ROUND(AVG(price)) AS average_fare
        FROM historical_fares
        WHERE travel_class = 'Economy'
        GROUP BY airline
        ORDER BY average_fare
    """)

    # 6) Economy average fare by departure time
    departure_economy = run_query("""
        SELECT departure_time, ROUND(AVG(price)) AS average_fare
        FROM historical_fares
        WHERE travel_class = 'Economy'
        GROUP BY departure_time
    """)

    # 7) Revenue by route for MY airline
    revenue_by_route = run_query("""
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