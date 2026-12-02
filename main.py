from fastapi import FastAPI, HTTPException, Query, Depends
from fastapi.responses import RedirectResponse
import os
from dashboard_api import router as dashboard_router
from fastapi.middleware.cors import CORSMiddleware
from pydantic import (
    BaseModel,
    Field,
    field_validator,
    model_validator
)
from typing import Optional
import pandas as pd
import joblib
import uuid

from database import get_connection


# --------------------------------------------------
# 1. CREATE FASTAPI APPLICATION
# --------------------------------------------------

app = FastAPI(
    title="Dharaneeti - Airfare Analysis API",
    description="Airfare prediction and revenue management API",
    version="2.0.0"
)

app.include_router(dashboard_router)
import os

origins = [
    "http://127.0.0.1:5500",
    "http://localhost:5500",
    "https://dharaneeti-app.onrender.com"
]
# Extra allowed websites (comma separated) can be set with the EXTRA_ORIGINS env variable
origins += [o.strip() for o in os.getenv("EXTRA_ORIGINS", "").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)

# --------------------------------------------------
# 2. LOAD TRAINED XGBOOST MODEL
# --------------------------------------------------

model = joblib.load(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "airfare_xgboost_pipeline.pkl")
)


# --------------------------------------------------
# 3. ALLOWED CATEGORY VALUES
# --------------------------------------------------

CATEGORY_OPTIONS = {

    "airline": [
        "AirAsia", "Air_India", "GO_FIRST",
        "Indigo", "SpiceJet", "Vistara"
    ],

    "source_city": [
        "Bangalore", "Chennai", "Delhi",
        "Hyderabad", "Kolkata", "Mumbai"
    ],

    "destination_city": [
        "Bangalore", "Chennai", "Delhi",
        "Hyderabad", "Kolkata", "Mumbai"
    ],

    "departure_time": [
        "Early_Morning", "Morning", "Afternoon",
        "Evening", "Night", "Late_Night"
    ],

    "arrival_time": [
        "Early_Morning", "Morning", "Afternoon",
        "Evening", "Night", "Late_Night"
    ],

    "stops": [
        "zero", "one", "two_or_more"
    ],

    "class_": [
        "Economy", "Business"
    ]
}


# --------------------------------------------------
# 4. FLIGHT INPUT MODEL
# --------------------------------------------------

class FlightDetails(BaseModel):

    source_city: str
    destination_city: str
    departure_time: str
    arrival_time: str
    stops: str

    class_: str = Field(alias="class")

    duration: float = Field(gt=0)
    days_left: int = Field(ge=1,le=49)

    model_config = {
        "populate_by_name": True
    }

    @field_validator(
        "source_city",
        "destination_city",
        "departure_time",
        "arrival_time",
        "stops",
        "class_",
        mode="before"
    )
    @classmethod
    def validate_categories(cls, value, info):

        field = info.field_name

        if not isinstance(value, str):
            raise ValueError(
                f"{field} must be a string."
            )

        value = value.strip()

        if value == "":
            raise ValueError(
                f"{field} cannot be empty."
            )

        allowed_values = CATEGORY_OPTIONS[field]

        if value not in allowed_values:
            raise ValueError(
                f"Invalid {field}. "
                f"Allowed values: {allowed_values}"
            )

        return value

    @model_validator(mode="after")
    def validate_cities(self):

        if self.source_city == self.destination_city:
            raise ValueError(
                "Source city and destination city cannot be the same."
            )

        return self


# --------------------------------------------------
# 5. MANAGED FLIGHT INPUT MODEL
# --------------------------------------------------

class ManagedFlight(BaseModel):

    source_city: str
    destination_city: str
    travel_class: str
    departure_time: str
    stops: str
    days_left: int = Field(ge=1,le=49)
    seats: int = Field(gt=0)
    operating_cost: float = Field(gt=0)
    my_fare: float = Field(gt=0)
    model_fare: float = Field(gt=0)

    @model_validator(mode="after")
    def validate_route(self):

        if self.source_city == self.destination_city:
            raise ValueError(
                "Source and destination cannot be the same."
            )

        return self

@app.get("/model-fare")
def model_fare(
    airline: str,
    source_city: str,
    destination_city: str,
    travel_class: str,
    departure_time: str,
    stops: str,
 days_left: int = Query(ge=1, le=49),
    arrival_time: str = "Afternoon",
    duration: float = Query(default=2.5, gt=0)
):
    if source_city == destination_city:
        raise HTTPException(status_code=400, detail="Source and destination cannot be the same.")

    input_data = pd.DataFrame([{
        "airline": airline,
        "source_city": source_city,
        "departure_time": departure_time,
        "stops": stops,
        "arrival_time": arrival_time,
        "destination_city": destination_city,
        "class": travel_class,
        "duration": duration,
        "days_left": days_left
    }])

    price = round(float(model.predict(input_data)[0]), 2)
    return {"model_fare": price}
# --------------------------------------------------
# 6. HOME + AIRLINES API
# --------------------------------------------------

@app.get("/")
def home():
    return RedirectResponse("/dashboard.html")


# All airlines (used by the dropdown in the header of every page)
@app.get("/airlines")
def get_airlines():
    try:
        connection = get_connection()
        cursor = connection.cursor()
        try:
            cursor.execute(
                "SELECT DISTINCT airline FROM historical_fares ORDER BY airline"
            )
            airlines = [row[0] for row in cursor.fetchall()]
        finally:
            cursor.close()
            connection.close()
        if airlines:
            return {"airlines": airlines}
    except Exception:
        pass        # database not reachable -> use the built-in list

    return {"airlines": CATEGORY_OPTIONS["airline"]}


# --------------------------------------------------
# 7. SIX AIRLINE PRICE PREDICTION API
# --------------------------------------------------

@app.post("/predict")
def predict_fare(
    flight: FlightDetails
):

    connection = None
    cursor = None

    try:

        prediction_batch_id = str(uuid.uuid4())

        predictions = []

        connection = get_connection()
        cursor = connection.cursor()

        insert_query = """
            INSERT INTO prediction_history (
                prediction_batch_id,
                airline,
                source_city,
                destination_city,
                departure_time,
                arrival_time,
                stops,
                travel_class,
                duration,
                days_left,
                predicted_price
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """

        records = []

        for airline in CATEGORY_OPTIONS["airline"]:

            input_data = pd.DataFrame([{
                "airline": airline,
                "source_city": flight.source_city,
                "departure_time": flight.departure_time,
                "stops": flight.stops,
                "arrival_time": flight.arrival_time,
                "destination_city": flight.destination_city,
                "class": flight.class_,
                "duration": flight.duration,
                "days_left": flight.days_left
            }])

            prediction = model.predict(input_data)[0]

            predicted_price = round(float(prediction), 2)

            predictions.append({
                "airline": airline,
                "predicted_price": predicted_price,
                "currency": "INR"
            })

            records.append((
                prediction_batch_id,
                airline,
                flight.source_city,
                flight.destination_city,
                flight.departure_time,
                flight.arrival_time,
                flight.stops,
                flight.class_,
                flight.duration,
                flight.days_left,
                predicted_price
            ))

        cursor.executemany(insert_query, records)

        connection.commit()

        return {
            "prediction_batch_id": prediction_batch_id,
            "source_city": flight.source_city,
            "destination_city": flight.destination_city,
            "predictions": predictions,
            "message": "Six airline predictions saved successfully."
        }

    except Exception as e:

        if connection:
            connection.rollback()

        raise HTTPException(
            status_code=500,
            detail=f"Prediction failed: {str(e)}"
        )

    finally:

        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()


# --------------------------------------------------
# 8. DASHBOARD SUMMARY API
# --------------------------------------------------

@app.get("/dashboard/summary")
def dashboard_summary():

    connection = None
    cursor = None

    try:

        connection = get_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute("""
            SELECT
                COUNT(*) AS total_flights,
                ROUND(AVG(price), 2) AS average_price,
                MIN(price) AS minimum_price,
                MAX(price) AS maximum_price,
                COUNT(DISTINCT airline) AS total_airlines,
                ROUND(AVG(duration), 2) AS average_duration,
                ROUND(AVG(days_left), 2) AS average_days_left
            FROM historical_fares
        """)

        summary = cursor.fetchone()

        return summary

    finally:

        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()


# --------------------------------------------------
# 9. COMPETITOR FARE BENCHMARKING API
# --------------------------------------------------

@app.get("/benchmark")
def get_competitor_benchmark(

    source_city: str,
    destination_city: str,

    travel_class: Optional[str] = Query(default=None),
    departure_time: Optional[str] = Query(default=None),
    stops: Optional[str] = Query(default=None),
    days_left: Optional[int] = Query(default=None, ge=1)
):

    connection = None
    cursor = None

    try:

        connection = get_connection()
        cursor = connection.cursor(dictionary=True)

        query = """
            SELECT
                airline,
                ROUND(AVG(price), 2) AS average_fare,
                MIN(price) AS minimum_fare,
                MAX(price) AS maximum_fare,
                COUNT(*) AS total_records
            FROM historical_fares
            WHERE source_city = %s
              AND destination_city = %s
        """

        parameters = [source_city, destination_city]

        if travel_class:

            query += " AND travel_class = %s"
            parameters.append(travel_class)

        if departure_time:

            query += " AND departure_time = %s"
            parameters.append(departure_time)

        if stops:

            query += " AND stops = %s"
            parameters.append(stops)

        if days_left is not None:

            query += " AND days_left = %s"
            parameters.append(days_left)

        query += """
            GROUP BY airline
            ORDER BY average_fare ASC
        """

        cursor.execute(query, parameters)

        results = cursor.fetchall()

        return {
            "source_city": source_city,
            "destination_city": destination_city,
            "travel_class": travel_class,
            "competitor_comparison": results,
            "currency": "INR"
        }

    except Exception:

        raise HTTPException(
            status_code=500,
            detail="Unable to retrieve competitor fare comparison."
        )

    finally:

        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()


# --------------------------------------------------
# 10. TRENDS API
# --------------------------------------------------

@app.get("/trends")
def get_trends():

    connection = None
    cursor = None

    try:

        connection = get_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute("""
            SELECT
                days_left,
                ROUND(AVG(price), 2) AS average_fare,
                COUNT(*) AS total_flights
            FROM historical_fares
            GROUP BY days_left
            ORDER BY days_left
        """)

        days_left_trend = cursor.fetchall()

        cursor.execute("""
            SELECT
                airline,
                travel_class,
                ROUND(AVG(price), 2) AS average_fare,
                COUNT(*) AS total_flights
            FROM historical_fares
            GROUP BY airline, travel_class
            ORDER BY airline, travel_class
        """)

        airline_class_trend = cursor.fetchall()

        cursor.execute("""
            SELECT
                departure_time,
                ROUND(AVG(price), 2) AS average_fare,
                COUNT(*) AS total_flights
            FROM historical_fares
            GROUP BY departure_time
            ORDER BY average_fare
        """)

        departure_time_trend = cursor.fetchall()

        cursor.execute("""
            SELECT
                source_city,
                destination_city,
                ROUND(AVG(price), 2) AS average_fare,
                COUNT(*) AS total_flights
            FROM historical_fares
            GROUP BY source_city, destination_city
            ORDER BY average_fare
        """)

        route_trend = cursor.fetchall()

        return {
            "days_left_trend": days_left_trend,
            "airline_class_trend": airline_class_trend,
            "departure_time_trend": departure_time_trend,
            "route_trend": route_trend
        }

    except Exception:

        raise HTTPException(
            status_code=500,
            detail="Unable to fetch trend analysis."
        )

    finally:

        if cursor:
            cursor.close()

        if connection:
            connection.close()


# --------------------------------------------------
# 11. GET ALL PREDICTION HISTORY
# --------------------------------------------------

@app.get("/history")
def get_prediction_history():

    connection = None
    cursor = None

    try:

        connection = get_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute("""
            SELECT *
            FROM prediction_history
            ORDER BY created_at DESC
        """)

        history = cursor.fetchall()

        return {
            "total_records": len(history),
            "prediction_history": history
        }

    except Exception:

        raise HTTPException(
            status_code=500,
            detail="Unable to fetch prediction history."
        )

    finally:

        if cursor:
            cursor.close()

        if connection:
            connection.close()


# --------------------------------------------------
# 12. GET PREDICTION HISTORY BY BATCH ID
# --------------------------------------------------

@app.get("/history/{batch_id}")
def get_prediction_by_batch(
    batch_id: str
):

    connection = None
    cursor = None

    try:

        connection = get_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute("""
            SELECT *
            FROM prediction_history
            WHERE prediction_batch_id = %s
            ORDER BY predicted_price ASC
        """, (batch_id,))

        predictions = cursor.fetchall()

        if not predictions:
            raise HTTPException(
                status_code=404,
                detail="Prediction batch not found."
            )

        return {
            "prediction_batch_id": batch_id,
            "total_predictions": len(predictions),
            "predictions": predictions
        }

    except HTTPException:
        raise

    except Exception:

        raise HTTPException(
            status_code=500,
            detail="Unable to fetch prediction batch."
        )

    finally:

        if cursor:
            cursor.close()

        if connection:
            connection.close()


# --------------------------------------------------
# 13. ADD MANAGED FLIGHT
# --------------------------------------------------

@app.post("/my-flights")
def add_managed_flight(
    flight: ManagedFlight
):

    connection = None
    cursor = None

    try:

        connection = get_connection()
        cursor = connection.cursor()

        query = """
            INSERT INTO managed_flights (
                source_city,
                destination_city,
                travel_class,
                departure_time,
                stops,
                days_left,
                seats,
                operating_cost,
                my_fare,
                model_fare
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """

        values = (
            flight.source_city,
            flight.destination_city,
            flight.travel_class,
            flight.departure_time,
            flight.stops,
            flight.days_left,
            flight.seats,
            flight.operating_cost,
            flight.my_fare,
            flight.model_fare
        )

        # Do not save the exact same scenario twice
        cursor.execute("""
            SELECT id FROM managed_flights
            WHERE source_city = %s AND destination_city = %s
              AND travel_class = %s AND departure_time = %s
              AND stops = %s AND days_left = %s AND seats = %s
              AND operating_cost = %s AND my_fare = %s
            LIMIT 1
        """, values[:9])
        if cursor.fetchone():
            raise HTTPException(
                status_code=409,
                detail="This exact scenario is already saved. Change a value to save a new one."
            )

        cursor.execute(query, values)

        connection.commit()

        return {
            "message": "Flight added successfully.",
            "flight_id": cursor.lastrowid
        }

    except HTTPException:
        raise

    except Exception:

        if connection:
            connection.rollback()

        raise HTTPException(
            status_code=500,
            detail="Unable to add managed flight."
        )

    finally:

        if cursor:
            cursor.close()

        if connection:
            connection.close()


# --------------------------------------------------
# 14. GET MANAGED FLIGHTS
# --------------------------------------------------

@app.get("/my-flights")
def get_managed_flights():

    connection = None
    cursor = None

    try:

        connection = get_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute("""
            SELECT *
            FROM managed_flights
            ORDER BY created_at DESC
        """)

        flights = cursor.fetchall()

        return {
            "total_flights": len(flights),
            "managed_flights": flights
        }

    except Exception:

        raise HTTPException(
            status_code=500,
            detail="Unable to fetch managed flights."
        )

    finally:

        if cursor:
            cursor.close()

        if connection:
            connection.close()


# --------------------------------------------------
# 15. REVENUE ANALYSIS API
# --------------------------------------------------

@app.get("/revenue-analysis")
def revenue_analysis():

    connection = None
    cursor = None

    try:

        connection = get_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute("""
            SELECT
                id,
                source_city,
                destination_city,
                travel_class,
                departure_time,
                stops,
                days_left,
                seats,
                operating_cost,
                my_fare,
                model_fare,

                ROUND(my_fare * seats, 2)
                    AS potential_revenue,

                ROUND((my_fare * seats) - operating_cost, 2)
                    AS estimated_profit,

                CEIL(operating_cost / my_fare)
                    AS break_even_tickets,

                ROUND(operating_cost / seats, 2)
                    AS break_even_fare

            FROM managed_flights
            ORDER BY id DESC
        """)

        results = cursor.fetchall()

        total_revenue = sum(
            flight["potential_revenue"] for flight in results
        )

        total_profit = sum(
            flight["estimated_profit"] for flight in results
        )

        return {
            "total_managed_flights": len(results),
            "total_potential_revenue": total_revenue,
            "total_estimated_profit": total_profit,
            "revenue_analysis": results,
            "currency": "INR"
        }

    except Exception:

        raise HTTPException(
            status_code=500,
            detail="Unable to calculate revenue analysis."
        )

    finally:

        if cursor:
            cursor.close()

        if connection:
            connection.close()


# --------------------------------------------------
# 16. GET MANAGED FLIGHT BY ID
# --------------------------------------------------

@app.get("/my-flights/{flight_id}")
def get_managed_flight(
    flight_id: int
):

    connection = None
    cursor = None

    try:

        connection = get_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute("""
            SELECT *
            FROM managed_flights
            WHERE id = %s
        """, (flight_id,))

        flight = cursor.fetchone()

        if not flight:
            raise HTTPException(
                status_code=404,
                detail="Managed flight not found."
            )

        return flight

    except HTTPException:
        raise

    except Exception:

        raise HTTPException(
            status_code=500,
            detail="Unable to retrieve managed flight."
        )

    finally:

        if cursor:
            cursor.close()

        if connection:
            connection.close()


# --------------------------------------------------
# 17. UPDATE MANAGED FLIGHT
# --------------------------------------------------

@app.put("/my-flights/{flight_id}")
def update_managed_flight(
    flight_id: int,
    flight: ManagedFlight
):

    connection = None
    cursor = None

    try:

        connection = get_connection()
        cursor = connection.cursor()

        cursor.execute("""
            SELECT id
            FROM managed_flights
            WHERE id = %s
        """, (flight_id,))

        existing_flight = cursor.fetchone()

        if not existing_flight:
            raise HTTPException(
                status_code=404,
                detail="Managed flight not found."
            )

        cursor.execute("""
            UPDATE managed_flights
            SET
                source_city = %s,
                destination_city = %s,
                travel_class = %s,
                departure_time = %s,
                stops = %s,
                days_left = %s,
                seats = %s,
                operating_cost = %s,
                my_fare = %s,
                model_fare = %s
            WHERE id = %s
        """, (
            flight.source_city,
            flight.destination_city,
            flight.travel_class,
            flight.departure_time,
            flight.stops,
            flight.days_left,
            flight.seats,
            flight.operating_cost,
            flight.my_fare,
            flight.model_fare,
            flight_id
        ))

        connection.commit()

        return {
            "message": "Managed flight updated successfully.",
            "flight_id": flight_id
        }

    except HTTPException:
        raise

    except Exception:

        if connection:
            connection.rollback()

        raise HTTPException(
            status_code=500,
            detail="Unable to update managed flight."
        )

    finally:

        if cursor:
            cursor.close()

        if connection:
            connection.close()


# --------------------------------------------------
# 18. DELETE MANAGED FLIGHT
# --------------------------------------------------

@app.delete("/my-flights/{flight_id}")
def delete_managed_flight(
    flight_id: int
):

    connection = None
    cursor = None

    try:

        connection = get_connection()
        cursor = connection.cursor()

        cursor.execute("""
            DELETE FROM managed_flights
            WHERE id = %s
        """, (flight_id,))

        if cursor.rowcount == 0:
            raise HTTPException(
                status_code=404,
                detail="Managed flight not found."
            )

        connection.commit()

        return {
            "message": "Managed flight deleted successfully.",
            "flight_id": flight_id
        }

    except HTTPException:
        raise

    except Exception:

        if connection:
            connection.rollback()

        raise HTTPException(
            status_code=500,
            detail="Unable to delete managed flight."
        )

    finally:

        if cursor:
            cursor.close()

        if connection:
            connection.close()


# --------------------------------------------------
# SERVE THE WEBSITE (frontend folder) FROM THE SAME APP
# Keep this at the very BOTTOM so API routes are matched first.
# Open: https://<your-url>/  ->  dashboard page
# --------------------------------------------------
import os
from fastapi.staticfiles import StaticFiles

app.mount(
    "/",
    StaticFiles(
        directory=os.path.join(os.path.dirname(__file__), "frontend"),
        html=True
    ),
    name="frontend"
)
